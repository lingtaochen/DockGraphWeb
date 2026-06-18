from fastapi import FastAPI, UploadFile, File
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import shutil
import tempfile
import uuid
import os
from pathlib import Path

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

@app.on_event("startup")
def startup_event():
    global model
    model_path = Path(MODEL_PATH)
    if not model_path.exists():
        # Fallback for local testing if running from within backend/
        model_path = Path(__file__).parent.parent / "DockGraph" / "experiments" / "pretrained" / "dockgraph.pt"
    if model_path.exists():
        model = DockGraphModel(str(model_path))
    else:
        print(f"Warning: Model not found at {model_path}. Please set MODEL_PATH.")

@app.post("/dock")
async def dock(protein_a: UploadFile = File(...), protein_b: UploadFile = File(...)):
    if not model:
        return {"error": "Model not loaded"}

    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        pdb_a_path = tmpdir / protein_a.filename
        pdb_b_path = tmpdir / protein_b.filename
        
        with open(pdb_a_path, "wb") as f:
            shutil.copyfileobj(protein_a.file, f)
        with open(pdb_b_path, "wb") as f:
            shutil.copyfileobj(protein_b.file, f)

        output_filename = f"docked_{uuid.uuid4().hex[:8]}.pdb"
        output_pdb_path = STATIC_DIR / output_filename
        
        metrics = model.predict(str(pdb_a_path), str(pdb_b_path), str(output_pdb_path))

        return {
            "metrics": {
                "dockq_score": metrics["confidence"],
                "displacement": metrics["displacement"]
            },
            "output_url": f"/download/{output_filename}"
        }

@app.get("/download/{filename}")
async def download_file(filename: str):
    file_path = STATIC_DIR / filename
    return FileResponse(file_path, filename=filename)
