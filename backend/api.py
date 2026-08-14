from typing import Optional, Dict, Any
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import shutil
import tempfile
import uuid
import os
import time
import asyncio
from pathlib import Path
import torch

from backend.inference import DockGraphModel

app = FastAPI(title="DockGraph API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

STATIC_DIR = Path("static_outputs")
STATIC_DIR.mkdir(exist_ok=True)

MODEL_PATH = os.getenv("MODEL_PATH", "DockGraph/experiments/pretrained/dockgraph.pt")
model = None

MAX_FILE_SIZE = 15 * 1024 * 1024  # 15 MB limit per PDB file

# Job queue and tracking dictionary
job_queue: asyncio.Queue = asyncio.Queue()
jobs: Dict[str, Dict[str, Any]] = {}
current_running_job_id: Optional[str] = None


def clean_old_outputs(max_age_hours: float = 2.0):
    """Automatically cleans up static output files older than max_age_hours."""
    now = time.time()
    for f in STATIC_DIR.glob("docked_*.pdb"):
        try:
            if now - f.stat().st_mtime > max_age_hours * 3600:
                f.unlink(missing_ok=True)
        except Exception:
            pass

    # Also clean up old jobs in memory (older than 1 hour)
    expired_ids = [
        jid for jid, info in list(jobs.items()) 
        if now - info.get("created_at", now) > 3600
    ]
    for jid in expired_ids:
        jobs.pop(jid, None)


def _run_sync_inference(params: dict) -> dict:
    """Runs model prediction synchronously in a worker thread."""
    if not model:
        raise RuntimeError("Model is not loaded on the server.")
    
    clean_old_outputs()

    output_filename = f"docked_{uuid.uuid4().hex[:8]}.pdb"
    output_pdb_path = STATIC_DIR / output_filename

    metrics = model.predict(
        params["pdb_a_path"],
        params["pdb_b_path"],
        str(output_pdb_path),
        bound_pdb=params.get("bound_path"),
        rec_chains=params.get("rec_chains_list"),
        lig_chains=params.get("lig_chains_list"),
    )

    return {
        "metrics": {
            "dockq_score": metrics["confidence"],
            "displacement": metrics["displacement"]
        },
        "chain_mapping": {
            "Protein A": metrics["receptor_chains"],
            "Protein B": metrics["ligand_chains"]
        },
        "evaluation": metrics.get("evaluation"),
        "output_url": f"/download/{output_filename}"
    }


async def queue_worker():
    """Background consumer ensuring strictly 1 prediction runs on the GPU at a time."""
    global current_running_job_id
    while True:
        job_id = await job_queue.get()
        current_running_job_id = job_id
        job_info = jobs.get(job_id)
        
        if not job_info:
            current_running_job_id = None
            job_queue.task_done()
            continue

        job_info["status"] = "running"
        tmpdir_path = job_info.get("tmpdir")

        try:
            # Run inference off the asyncio event loop thread
            result = await asyncio.to_thread(_run_sync_inference, job_info["params"])
            job_info["result"] = result
            job_info["status"] = "completed"
        except Exception as e:
            job_info["status"] = "error"
            job_info["error"] = str(e)
        finally:
            # Clean VRAM immediately after prediction
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            
            # Clean up temp input directory
            if tmpdir_path and os.path.exists(tmpdir_path):
                shutil.rmtree(tmpdir_path, ignore_errors=True)
            
            current_running_job_id = None
            job_queue.task_done()


@app.on_event("startup")
async def startup_event():
    global model
    model_path = Path(MODEL_PATH)
    if not model_path.exists():
        # Fallback for local testing if running from within backend/
        model_path = Path(__file__).parent.parent / "DockGraph" / "experiments" / "pretrained" / "dockgraph.pt"
    if model_path.exists():
        model = DockGraphModel(str(model_path))
    else:
        print(f"Warning: Model not found at {model_path}. Please set MODEL_PATH.")
    
    # Start the background single-GPU queue worker
    asyncio.create_task(queue_worker())


@app.get("/")
def read_root():
    return {
        "status": "ok", 
        "message": "DockGraph API is running and ready!",
        "queue_size": job_queue.qsize(),
        "is_busy": current_running_job_id is not None
    }


async def save_and_validate_file(upload_file: UploadFile, target_path: Path):
    """Saves file while strictly enforcing maximum size limit."""
    size = 0
    with open(target_path, "wb") as f:
        while chunk := await upload_file.read(1024 * 1024):  # 1MB chunks
            size += len(chunk)
            if size > MAX_FILE_SIZE:
                raise HTTPException(
                    status_code=400, 
                    detail=f"File '{upload_file.filename}' exceeds maximum allowed size of 15MB."
                )
            f.write(chunk)


@app.post("/dock")
async def dock(
    protein_a: UploadFile = File(...), 
    protein_b: UploadFile = File(...),
    protein_bound: Optional[UploadFile] = File(None),
    receptor_chains: Optional[str] = Form(None),
    ligand_chains: Optional[str] = Form(None)
):
    if not model:
        raise HTTPException(status_code=503, detail="Model not loaded on server.")

    # Create temporary directory for input files
    tmpdir = tempfile.mkdtemp(prefix="dock_in_")
    tmpdir_path = Path(tmpdir)

    try:
        pdb_a_path = tmpdir_path / (protein_a.filename or "protein_a.pdb")
        pdb_b_path = tmpdir_path / (protein_b.filename or "protein_b.pdb")

        await save_and_validate_file(protein_a, pdb_a_path)
        await save_and_validate_file(protein_b, pdb_b_path)

        bound_path = None
        if protein_bound:
            bound_path = tmpdir_path / (protein_bound.filename or "bound.pdb")
            await save_and_validate_file(protein_bound, bound_path)

        rec_chains_list = [c.strip() for c in receptor_chains.split(',')] if receptor_chains else None
        lig_chains_list = [c.strip() for c in ligand_chains.split(',')] if ligand_chains else None

        job_id = uuid.uuid4().hex
        
        # Calculate queue position:
        # If server is idle and queue is empty, position is 0 (runs immediately)
        # If server is busy or queue has jobs, position is queue size + 1
        queue_pos = job_queue.qsize() + (1 if current_running_job_id is not None else 0)

        jobs[job_id] = {
            "id": job_id,
            "status": "queued",
            "created_at": time.time(),
            "tmpdir": tmpdir,
            "params": {
                "pdb_a_path": str(pdb_a_path),
                "pdb_b_path": str(pdb_b_path),
                "bound_path": str(bound_path) if bound_path else None,
                "rec_chains_list": rec_chains_list,
                "lig_chains_list": lig_chains_list,
            },
            "result": None,
            "error": None
        }

        await job_queue.put(job_id)

        return {
            "job_id": job_id,
            "status": "queued",
            "queue_position": queue_pos
        }

    except Exception as e:
        shutil.rmtree(tmpdir, ignore_errors=True)
        if isinstance(e, HTTPException):
            raise e
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/job/{job_id}")
async def get_job_status(job_id: str):
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or expired.")

    queue_pos = 0
    if job["status"] == "queued":
        queued_ids = [jid for jid, j in jobs.items() if j.get("status") == "queued"]
        try:
            queue_pos = queued_ids.index(job_id) + 1
        except ValueError:
            queue_pos = 1

    return {
        "job_id": job_id,
        "status": job["status"],
        "queue_position": queue_pos if job["status"] == "queued" else 0,
        "result": job.get("result"),
        "error": job.get("error")
    }


@app.get("/download/{filename}")
async def download_file(filename: str):
    file_path = STATIC_DIR / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="File not found or expired.")
    return FileResponse(file_path, filename=filename)
