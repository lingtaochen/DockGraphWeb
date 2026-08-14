"use client";

import React, { useState, useRef, useEffect } from "react";
import { UploadCloud, FileType, CheckCircle, Activity, Download, Play, AlertCircle, Loader2, MousePointer2, Layers, X } from "lucide-react";

// The Viewer component needs to dynamically import 3dmol so it doesn't crash SSR
function InteractiveViewer({ pdbUrl, chainMapping }: { pdbUrl: string, chainMapping: { "Protein A": string[], "Protein B": string[] } }) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"cartoon" | "surface">("cartoon");
  const [colorMode, setColorMode] = useState<"protein" | "chain">("protein");

  const colors = ["#6366f1", "#10b981", "#f43f5e", "#eab308", "#a855f7", "#ec4899", "#06b6d4"];
  const chainColorMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    let idx = 0;
    ["Protein A", "Protein B"].forEach((p) => {
      chainMapping[p as keyof typeof chainMapping]?.forEach((c) => {
        map[c] = colors[idx % colors.length];
        idx++;
      });
    });
    return map;
  }, [chainMapping]);

  useEffect(() => {
    let viewer: any = null;
    let isMounted = true;

    const renderModel = async () => {
      // Import 3dmol.js dynamically
      const $3Dmol = await import("3dmol");
      
      if (!viewerRef.current || !isMounted) return;
      
      const container = viewerRef.current;
      container.innerHTML = "";
      viewer = $3Dmol.createViewer(container, {
        backgroundColor: "#0a0a0a", // dark background matching UI
      });

      // Override mouse bindings (Right-click -> Pan, Middle-click -> block)
      container.addEventListener("contextmenu", (e) => e.preventDefault());
      
      const proxyMouse = (e: MouseEvent) => {
        if (!e.isTrusted) return;
        
        // Block middle click
        if (e.button === 1 || (e.buttons & 4)) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }

        // Convert right click to Ctrl+Left click (Pan)
        if (e.button === 2 || (e.buttons & 2)) {
          e.stopPropagation();
          e.preventDefault();
          const newEvent = new MouseEvent(e.type, {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: e.clientX,
            clientY: e.clientY,
            movementX: e.movementX,
            movementY: e.movementY,
            ctrlKey: true,
            button: 0,
            buttons: e.type === "mouseup" ? 0 : 1
          });
          e.target?.dispatchEvent(newEvent);
        }
      };

      container.addEventListener("mousedown", proxyMouse, true);
      container.addEventListener("mousemove", proxyMouse, true);
      container.addEventListener("mouseup", proxyMouse, true);

      try {
        const response = await fetch(pdbUrl, {
          headers: {
            "Bypass-Tunnel-Reminder": "true",
            "ngrok-skip-browser-warning": "true"
          }
        });
        const pdbData = await response.text();
        
        viewer.addModel(pdbData, "pdb");

        const colorfunc = (atom: any) => {
          const chain = atom.chain || "default";
          
          if (colorMode === "protein") {
            if (chainMapping["Protein A"]?.includes(chain)) {
              return "#6366f1"; // Indigo
            } else if (chainMapping["Protein B"]?.includes(chain)) {
              return "#10b981"; // Emerald
            }
            return "#f43f5e"; // Fallback
          } else {
            return chainColorMap[chain] || "#f43f5e";
          }
        };

        // Apply ChimeraX style visual representations
        if (mode === "cartoon") {
          viewer.setStyle({}, { cartoon: { colorfunc } });
        } else {
          viewer.setStyle({}, { stick: { colorfunc } });
          viewer.addSurface($3Dmol.SurfaceType.VDW, {
            opacity: 0.9,
            colorfunc
          });
        }

        viewer.zoomTo();
        viewer.render();
      } catch (e) {
        console.error("Failed to load or render PDB:", e);
      }
    };

    renderModel();

    return () => {
      isMounted = false;
      if (viewer) viewer.removeAllModels();
    };
  }, [pdbUrl, mode, colorMode, chainMapping]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-white flex items-center gap-2">
          <MousePointer2 className="w-4 h-4 text-neutral-400" />
          Interactive 3D Viewer
        </h3>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1 bg-neutral-900 border border-white/10 rounded-lg p-1">
            <button 
              onClick={() => setColorMode("protein")}
              className={`text-xs px-3 py-1.5 rounded-md transition-colors ${colorMode === "protein" ? "bg-white text-black font-medium" : "text-neutral-400 hover:text-white"}`}
            >
              By Protein
            </button>
            <button 
              onClick={() => setColorMode("chain")}
              className={`text-xs px-3 py-1.5 rounded-md transition-colors ${colorMode === "chain" ? "bg-white text-black font-medium" : "text-neutral-400 hover:text-white"}`}
            >
              By Chain
            </button>
          </div>
          <div className="flex items-center gap-1 bg-neutral-900 border border-white/10 rounded-lg p-1">
            <button 
              onClick={() => setMode("cartoon")}
              className={`text-xs px-3 py-1.5 rounded-md transition-colors ${mode === "cartoon" ? "bg-white text-black font-medium" : "text-neutral-400 hover:text-white"}`}
            >
              Cartoon
            </button>
            <button 
              onClick={() => setMode("surface")}
              className={`text-xs px-3 py-1.5 rounded-md transition-colors ${mode === "surface" ? "bg-white text-black font-medium" : "text-neutral-400 hover:text-white"}`}
            >
              Surface
            </button>
          </div>
        </div>
      </div>
      <div className="w-full h-[350px] rounded-xl border border-white/10 overflow-hidden relative shadow-inner cursor-grab active:cursor-grabbing">
        <div 
          ref={viewerRef} 
          className="absolute inset-0 bg-[#0a0a0a]"
        />
        {colorMode === "protein" && (
          <div className="absolute bottom-4 left-4 z-10 flex flex-col gap-2 bg-black/80 backdrop-blur-md p-3 rounded-xl border border-white/10 pointer-events-none">
             <div className="flex items-center gap-2">
               <div className="w-3 h-3 rounded-full bg-indigo-500"></div>
               <span className="text-xs font-medium text-white">Protein A</span>
             </div>
             <div className="flex items-center gap-2">
               <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
               <span className="text-xs font-medium text-white">Protein B</span>
             </div>
          </div>
        )}
        {colorMode === "chain" && (
          <div className="absolute bottom-4 left-4 z-10 flex gap-6 bg-black/80 backdrop-blur-md p-4 rounded-xl border border-white/10 pointer-events-none">
            {["Protein A", "Protein B"].map(protein => (
              <div key={protein} className="flex flex-col gap-2">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">{protein}</span>
                {chainMapping[protein as keyof typeof chainMapping]?.map(chain => (
                  <div key={chain} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: chainColorMap[chain] }}></div>
                    <span className="text-xs font-medium text-white">Chain {chain}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-xs text-neutral-500 text-center">
        <span className="font-medium text-white">Left-click:</span> Rotate • <span className="font-medium text-white">Right-click:</span> Pan • <span className="font-medium text-white">Scroll:</span> Zoom
      </p>
    </div>
  );
}

export default function DockingDashboard() {
  const [proteinA, setProteinA] = useState<File | null>(null);
  const [proteinB, setProteinB] = useState<File | null>(null);
  const [proteinBound, setProteinBound] = useState<File | null>(null);
  const [recChains, setRecChains] = useState("");
  const [ligChains, setLigChains] = useState("");
  const [loading, setLoading] = useState(false);
  const [queuePosition, setQueuePosition] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    metrics: { dockq_score: number; displacement: number };
    chain_mapping: { "Protein A": string[], "Protein B": string[] };
    evaluation?: {
      dockq: number;
      fnat: number;
      irmsd: number;
      lrmsd: number;
      quality: string;
      acceptable_plus: boolean;
    };
    output_url: string;
  } | null>(null);

  const fileInputA = useRef<HTMLInputElement>(null);
  const fileInputB = useRef<HTMLInputElement>(null);

  const loadTestSample = async () => {
    setError(null);
    setLoading(true);
    setQueuePosition(null);
    setResult(null);

    try {
      const aBlob = await fetch('/1A2K_r_u.pdb').then(r => r.blob());
      const bBlob = await fetch('/1A2K_l_u.pdb').then(r => r.blob());
      const boundBlob = await fetch('/1A2K_b.pdb').then(r => r.blob());

      setProteinA(new File([aBlob], "1A2K_r_u.pdb"));
      setProteinB(new File([bBlob], "1A2K_l_u.pdb"));
      setProteinBound(new File([boundBlob], "1A2K_b.pdb"));
      setRecChains("A,B");
      setLigChains("C");

      setTimeout(() => {
        setResult({
          metrics: {
            dockq_score: 0.9897,
            displacement: 0.09
          },
          chain_mapping: {
            "Protein A": ["A", "B"],
            "Protein B": ["C"]
          },
          evaluation: {
            dockq: 0.9792,
            fnat: 1.0000,
            irmsd: 0.3247,
            lrmsd: 1.1396,
            quality: "high",
            acceptable_plus: true
          },
          output_url: "/1A2K_predicted.pdb"
        });
        setLoading(false);
      }, 1500);
    } catch (e) {
      console.error(e);
      setError("Failed to load local test sample files.");
      setLoading(false);
    }
  };

  const runDocking = async () => {
    if (!proteinA || !proteinB) {
      setError("Please upload both Protein A and Protein B PDB files.");
      return;
    }

    const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB limit
    if (proteinA.size > MAX_FILE_SIZE) {
      setError("Protein A file exceeds the maximum allowed size of 15MB.");
      return;
    }
    if (proteinB.size > MAX_FILE_SIZE) {
      setError("Protein B file exceeds the maximum allowed size of 15MB.");
      return;
    }
    if (proteinBound && proteinBound.size > MAX_FILE_SIZE) {
      setError("Bound structure file exceeds the maximum allowed size of 15MB.");
      return;
    }
    
    setError(null);
    setLoading(true);
    setQueuePosition(null);
    setResult(null);

    const formData = new FormData();
    formData.append("protein_a", proteinA);
    formData.append("protein_b", proteinB);
    if (proteinBound) formData.append("protein_bound", proteinBound);
    if (recChains) formData.append("receptor_chains", recChains);
    if (ligChains) formData.append("ligand_chains", ligChains);

    try {
      const baseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const response = await fetch(`${baseUrl}/dock`, {
        method: "POST",
        body: formData,
        headers: {
          "Bypass-Tunnel-Reminder": "true",
          "ngrok-skip-browser-warning": "true"
        }
      });

      if (!response.ok) {
        if (response.status === 502 || response.status === 504 || response.status === 404) {
          throw new Error("The backend server is currently offline. Please use \"Load 1A2K Sample\" as a sample to see the website prototype.");
        }
        const errJson = await response.json().catch(() => null);
        throw new Error(errJson?.detail || errJson?.error || "Docking submission failed on the server.");
      }

      const initData = await response.json();
      if (initData.error || initData.detail) {
        throw new Error(initData.error || initData.detail);
      }

      // If async job queue system is active
      if (initData.job_id) {
        const jobId = initData.job_id;
        if (initData.queue_position && initData.queue_position > 0) {
          setQueuePosition(initData.queue_position);
        }

        const pollInterval = 600;
        const maxPollDuration = 300000; // 5 mins timeout
        const startTime = Date.now();

        while (true) {
          await new Promise(res => setTimeout(res, pollInterval));

          if (Date.now() - startTime > maxPollDuration) {
            throw new Error("Prediction request timed out. Please try again.");
          }

          const statusRes = await fetch(`${baseUrl}/job/${jobId}`, {
            headers: {
              "Bypass-Tunnel-Reminder": "true",
              "ngrok-skip-browser-warning": "true"
            }
          });

          if (!statusRes.ok) {
            throw new Error("Lost connection to server while waiting for prediction.");
          }

          const jobData = await statusRes.json();

          if (jobData.status === "queued") {
            if (jobData.queue_position > 0) {
              setQueuePosition(jobData.queue_position);
            }
          } else if (jobData.status === "running") {
            // Remove queue message once started
            setQueuePosition(null);
          } else if (jobData.status === "completed") {
            setQueuePosition(null);
            setResult({
              metrics: jobData.result.metrics,
              chain_mapping: jobData.result.chain_mapping,
              evaluation: jobData.result.evaluation,
              output_url: `${baseUrl}${jobData.result.output_url}`
            });
            break;
          } else if (jobData.status === "error") {
            throw new Error(jobData.error || "Docking prediction failed on server.");
          }
        }
      } else {
        // Fallback for direct responses
        setResult({
          metrics: initData.metrics,
          chain_mapping: initData.chain_mapping,
          evaluation: initData.evaluation,
          output_url: `${baseUrl}${initData.output_url}`
        });
      }
    } catch (err: any) {
      console.error(err);
      if (err.name === "TypeError" && err.message.includes("fetch")) {
        setError("The backend server is currently offline. Please use \"Load 1A2K Sample\" as a sample to see the website prototype.");
      } else {
        setError(err.message || "An unexpected error occurred.");
      }
    } finally {
      setLoading(false);
      setQueuePosition(null);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-sans selection:bg-indigo-500/30">
      <div className="max-w-6xl mx-auto px-6 py-12">
        <header className="mb-12 border-b border-white/10 pb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Activity className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-white to-neutral-400 bg-clip-text text-transparent">
                DockGraph ML
              </h1>
              <p className="text-neutral-400 text-sm mt-1 tracking-wide">
                Deep Learning Protein-Protein Docking System
              </p>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Input Panel */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-neutral-900/50 border border-white/10 rounded-2xl p-6 backdrop-blur-xl">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-medium flex items-center gap-2 text-white">
                  Input Structures
                </h2>
                <button 
                  onClick={loadTestSample}
                  className="text-xs bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 px-3 py-1.5 rounded-lg transition-colors font-medium border border-indigo-500/20"
                >
                  Load 1A2K Sample
                </button>
              </div>

              <div className="space-y-4">
                {/* Protein A */}
                <div className="p-4 rounded-xl border border-neutral-800 bg-black/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-white">Protein A (Receptor)</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-medium">Chains (Optional)</span>
                      <input 
                        type="text" 
                        placeholder="e.g. A,B" 
                        value={recChains}
                        onChange={e => setRecChains(e.target.value)}
                        className="bg-neutral-900 border border-neutral-700 rounded-md px-3 py-1 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-indigo-500 w-24"
                      />
                    </div>
                  </div>
                  <div className={`relative group rounded-lg border-2 border-dashed transition-all duration-300 py-4 flex flex-col items-center justify-center text-center overflow-hidden ${proteinA ? 'border-indigo-500/50 bg-indigo-500/5' : 'border-neutral-700 hover:border-neutral-500 bg-neutral-900'}`}>
                    {!proteinA && <input type="file" onChange={(e) => e.target.files && setProteinA(e.target.files[0])} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-50" title="Upload Protein A" />}
                    {proteinA ? (
                      <div className="flex items-center justify-between w-full px-6 z-50">
                        <div className="flex items-center gap-2 text-indigo-400">
                          <CheckCircle className="w-5 h-5" />
                          <p className="text-sm font-medium truncate max-w-[200px]">{proteinA.name}</p>
                        </div>
                        <button 
                          onClick={(e) => { e.stopPropagation(); setProteinA(null); }}
                          className="p-1.5 rounded-md hover:bg-indigo-500/20 text-neutral-400 hover:text-indigo-300 transition-colors pointer-events-auto"
                          title="Clear file"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 pointer-events-none text-neutral-400">
                        <UploadCloud className="w-5 h-5" />
                        <p className="text-sm">Upload .pdb file</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Protein B */}
                <div className="p-4 rounded-xl border border-neutral-800 bg-black/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-white">Protein B (Ligand)</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-medium">Chains (Optional)</span>
                      <input 
                        type="text" 
                        placeholder="e.g. C" 
                        value={ligChains}
                        onChange={e => setLigChains(e.target.value)}
                        className="bg-neutral-900 border border-neutral-700 rounded-md px-3 py-1 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-emerald-500 w-24"
                      />
                    </div>
                  </div>
                  <div className={`relative group rounded-lg border-2 border-dashed transition-all duration-300 py-4 flex flex-col items-center justify-center text-center overflow-hidden ${proteinB ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-neutral-700 hover:border-neutral-500 bg-neutral-900'}`}>
                    {!proteinB && <input type="file" onChange={(e) => e.target.files && setProteinB(e.target.files[0])} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-50" title="Upload Protein B" />}
                    {proteinB ? (
                      <div className="flex items-center justify-between w-full px-6 z-50">
                        <div className="flex items-center gap-2 text-emerald-400">
                          <CheckCircle className="w-5 h-5" />
                          <p className="text-sm font-medium truncate max-w-[200px]">{proteinB.name}</p>
                        </div>
                        <button 
                          onClick={(e) => { e.stopPropagation(); setProteinB(null); }}
                          className="p-1.5 rounded-md hover:bg-emerald-500/20 text-neutral-400 hover:text-emerald-300 transition-colors pointer-events-auto"
                          title="Clear file"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 pointer-events-none text-neutral-400">
                        <UploadCloud className="w-5 h-5" />
                        <p className="text-sm">Upload .pdb file</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bound Structure */}
                <div className="p-4 rounded-xl border border-neutral-800 bg-black/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-white">Bound Structure <span className="text-neutral-500 font-normal">(Optional for eval)</span></span>
                  </div>
                  <div className={`relative group rounded-lg border-2 border-dashed transition-all duration-300 py-4 flex flex-col items-center justify-center text-center overflow-hidden ${proteinBound ? 'border-purple-500/50 bg-purple-500/5' : 'border-neutral-700 hover:border-neutral-500 bg-neutral-900'}`}>
                    {!proteinBound && <input type="file" onChange={(e) => e.target.files && setProteinBound(e.target.files[0])} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-50" title="Upload Bound Structure" />}
                    {proteinBound ? (
                      <div className="flex items-center justify-between w-full px-6 z-50">
                        <div className="flex items-center gap-2 text-purple-400">
                          <CheckCircle className="w-5 h-5" />
                          <p className="text-sm font-medium truncate max-w-[200px]">{proteinBound.name}</p>
                        </div>
                        <button 
                          onClick={(e) => { e.stopPropagation(); setProteinBound(null); }}
                          className="p-1.5 rounded-md hover:bg-purple-500/20 text-neutral-400 hover:text-purple-300 transition-colors pointer-events-auto"
                          title="Clear file"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2 pointer-events-none text-neutral-400">
                        <UploadCloud className="w-5 h-5" />
                        <p className="text-sm">Upload true .pdb to evaluate</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {error && (
                <div className="mt-6 flex items-start gap-3 text-red-400 bg-red-400/10 p-4 rounded-lg border border-red-400/20">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p className="text-sm">{error}</p>
                </div>
              )}

              <button
                onClick={runDocking}
                disabled={loading || !proteinA || !proteinB}
                className="mt-8 w-full bg-white text-black font-semibold py-4 rounded-xl flex items-center justify-center gap-2 hover:bg-neutral-200 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 disabled:hover:bg-white"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Predicting...
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5" />
                    Run Docking Prediction
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Output Panel */}
          <div className="lg:col-span-7">
            <div className="bg-neutral-900/50 border border-white/10 rounded-2xl p-6 backdrop-blur-xl h-full flex flex-col">


              {!result && !loading && (
                <div className="flex-1 border-2 border-dashed border-white/5 rounded-xl flex flex-col items-center justify-center text-center p-8">
                  <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center mb-4">
                    <Activity className="w-8 h-8 text-neutral-500" />
                  </div>
                  <h3 className="text-lg font-medium text-white mb-2">No Prediction Yet</h3>
                  <p className="text-sm text-neutral-400 max-w-sm">
                    Upload two PDB files and run the docking prediction to view the predicted interface metrics and structure.
                  </p>
                </div>
              )}

              {loading && (
                <>
                  {queuePosition !== null && queuePosition > 0 ? (
                    <div className="flex-1 border-2 border-dashed border-amber-500/30 rounded-xl flex flex-col items-center justify-center text-center p-8 bg-amber-500/5">
                      <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-4 text-amber-400 shadow-lg shadow-amber-500/5">
                        <Layers className="w-7 h-7 animate-pulse" />
                      </div>
                      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-semibold uppercase tracking-wider mb-3">
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span>
                        Queue Position: #{queuePosition}
                      </div>
                      <h3 className="text-lg font-medium text-white mb-2">Waiting in Queue...</h3>
                      <p className="text-sm text-neutral-400 max-w-sm">
                        The server is currently computing another prediction. Your job will start automatically as soon as the GPU is free.
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 border-2 border-dashed border-indigo-500/20 rounded-xl flex flex-col items-center justify-center text-center p-8 bg-indigo-500/5">
                      <Loader2 className="w-10 h-10 text-indigo-400 animate-spin mb-6" />
                      <h3 className="text-lg font-medium text-white mb-2 animate-pulse">Model is running...</h3>
                      <p className="text-sm text-neutral-400">
                        Please wait while the structures are being analyzed.
                      </p>
                    </div>
                  )}
                </>
              )}

              {result && (
                <div className="flex-1 space-y-6 flex flex-col">
                  {/* Interactive 3D Viewer */}
                  <div>
                    <InteractiveViewer pdbUrl={result.output_url} chainMapping={result.chain_mapping} />
                  </div>

                  {/* Metrics Table */}
                  <div className="border border-white/10 rounded-xl overflow-hidden bg-black/20">
                    <table className="w-full text-left text-sm text-neutral-300">
                      <thead className="text-xs uppercase bg-white/5 text-neutral-400">
                        <tr>
                          <th className="px-6 py-4 font-medium tracking-wider">Metric</th>
                          <th className="px-6 py-4 font-medium tracking-wider text-right">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        <tr className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-6 py-4 font-medium text-white">Confidence</td>
                          <td className="px-6 py-4 text-right font-mono">{result.metrics.dockq_score.toFixed(4)}</td>
                        </tr>
                        <tr className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-6 py-4 font-medium text-white">Center Displacement</td>
                          <td className="px-6 py-4 text-right font-mono">{result.metrics.displacement.toFixed(2)} Å</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {result.evaluation && (
                    <div className="border border-purple-500/30 rounded-xl overflow-hidden bg-purple-500/5 mt-6">
                      <div className="px-6 py-3 border-b border-purple-500/20 bg-purple-500/10 flex items-center justify-between">
                        <span className="text-sm font-semibold text-purple-200">CAPRI Evaluation vs Ground Truth</span>
                        {result.evaluation.acceptable_plus ? (
                          <span className="text-xs font-bold bg-emerald-500/20 text-emerald-400 px-2 py-1 rounded">Acceptable+ : YES</span>
                        ) : (
                          <span className="text-xs font-bold bg-red-500/20 text-red-400 px-2 py-1 rounded">Acceptable+ : NO</span>
                        )}
                      </div>
                      <table className="w-full text-left text-sm text-neutral-300">
                        <tbody className="divide-y divide-purple-500/10">
                          <tr className="hover:bg-purple-500/10 transition-colors">
                            <td className="px-6 py-3 font-medium text-white">DockQ Score</td>
                            <td className="px-6 py-3 text-right font-mono text-white font-bold">
                              {result.evaluation.dockq.toFixed(4)} <span className="text-purple-300 font-normal text-xs ml-1 uppercase">({result.evaluation.quality})</span>
                            </td>
                          </tr>
                          <tr className="hover:bg-purple-500/10 transition-colors">
                            <td className="px-6 py-3 font-medium text-white">fnat <span className="text-neutral-500">(Fraction Native Contacts)</span></td>
                            <td className="px-6 py-3 text-right font-mono">{result.evaluation.fnat.toFixed(4)}</td>
                          </tr>
                          <tr className="hover:bg-purple-500/10 transition-colors">
                            <td className="px-6 py-3 font-medium text-white">I-RMSD <span className="text-neutral-500">(Interface)</span></td>
                            <td className="px-6 py-3 text-right font-mono">{result.evaluation.irmsd.toFixed(4)} Å</td>
                          </tr>
                          <tr className="hover:bg-purple-500/10 transition-colors">
                            <td className="px-6 py-3 font-medium text-white">L-RMSD <span className="text-neutral-500">(Ligand)</span></td>
                            <td className="px-6 py-3 text-right font-mono">{result.evaluation.lrmsd.toFixed(4)} Å</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Download Action */}
                  <div className="mt-auto pt-6">
                    <a 
                      href={result.output_url}
                      download="docked_complex.pdb"
                      className="w-full flex items-center justify-between p-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-neutral-800 flex items-center justify-center text-white">
                          <FileType className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-sm font-medium text-white">predicted_complex.pdb</p>
                          <p className="text-xs text-neutral-400">PDB Format • Ready for Download</p>
                        </div>
                      </div>
                      <div className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center group-hover:scale-105 transition-transform">
                        <Download className="w-4 h-4" />
                      </div>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
