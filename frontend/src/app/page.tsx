"use client";

import React, { useState, useRef, useEffect } from "react";
import { UploadCloud, FileType, CheckCircle, Activity, Download, Play, AlertCircle, Loader2, MousePointer2, Layers } from "lucide-react";

// The Viewer component needs to dynamically import 3dmol so it doesn't crash SSR
function InteractiveViewer({ pdbUrl, chainMapping }: { pdbUrl: string, chainMapping: { "Protein A": string[], "Protein B": string[] } }) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"cartoon" | "surface">("cartoon");
  const [colorMode, setColorMode] = useState<"protein" | "chain">("protein");

  useEffect(() => {
    let viewer: any = null;
    let isMounted = true;

    const renderModel = async () => {
      // Import 3dmol.js dynamically
      const $3Dmol = await import("3dmol");
      
      if (!viewerRef.current || !isMounted) return;
      
      viewerRef.current.innerHTML = "";
      viewer = $3Dmol.createViewer(viewerRef.current, {
        backgroundColor: "#0a0a0a", // dark background matching UI
      });

      try {
        const response = await fetch(pdbUrl, {
          headers: {
            "Bypass-Tunnel-Reminder": "true",
            "ngrok-skip-browser-warning": "true"
          }
        });
        const pdbData = await response.text();
        
        viewer.addModel(pdbData, "pdb");

        const colors = ["#6366f1", "#10b981", "#f43f5e", "#eab308", "#a855f7", "#ec4899", "#06b6d4"];
        const chainColors: Record<string, string> = {};
        let colorIdx = 0;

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
            if (!chainColors[chain]) {
              chainColors[chain] = colors[colorIdx % colors.length];
              colorIdx++;
            }
            return chainColors[chain];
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
      </div>
      <p className="text-xs text-neutral-500 text-center">
        Left-click to rotate • Scroll to zoom • Right-click to pan
      </p>
    </div>
  );
}

export default function DockingDashboard() {
  const [proteinA, setProteinA] = useState<File | null>(null);
  const [proteinB, setProteinB] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    metrics: { dockq_score: number; displacement: number };
    chain_mapping: { "Protein A": string[], "Protein B": string[] };
    output_url: string;
  } | null>(null);

  const fileInputA = useRef<HTMLInputElement>(null);
  const fileInputB = useRef<HTMLInputElement>(null);

  const handleFileUpload = (setFile: React.Dispatch<React.SetStateAction<File | null>>) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const runDocking = async () => {
    if (!proteinA || !proteinB) {
      setError("Please upload both Protein A and Protein B PDB files.");
      return;
    }
    
    setError(null);
    setLoading(true);
    setResult(null);

    const formData = new FormData();
    formData.append("protein_a", proteinA);
    formData.append("protein_b", proteinB);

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
          throw new Error("The backend server is currently offline. Please ensure your Mac server and tunnel are running.");
        }
        throw new Error("Docking prediction failed on the server.");
      }

      const data = await response.json();
      if (data.error) {
        throw new Error(data.error);
      }
      setResult({
        metrics: data.metrics,
        chain_mapping: data.chain_mapping,
        output_url: `${baseUrl}${data.output_url}`
      });
    } catch (err: any) {
      console.error(err);
      if (err.name === "TypeError" && err.message.includes("fetch")) {
        setError("The backend server is currently offline. Please ensure your Mac server and tunnel are running.");
      } else {
        setError(err.message || "An unexpected error occurred.");
      }
    } finally {
      setLoading(false);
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
              <h2 className="text-xl font-medium mb-6 flex items-center gap-2 text-white">
                Input Structures
              </h2>

              <div className="space-y-4">
                {/* Protein A */}
                <div 
                  className={`relative group rounded-xl border-2 border-dashed transition-all duration-300 p-6 flex flex-col items-center justify-center text-center overflow-hidden
                    ${proteinA ? 'border-indigo-500/50 bg-indigo-500/5' : 'border-neutral-700 hover:border-neutral-500 bg-neutral-900'}`}
                >
                  <input 
                    type="file" 
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        setProteinA(e.target.files[0]);
                      }
                    }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-50" 
                    title="Upload Protein A"
                  />
                  {proteinA ? (
                    <div className="flex flex-col items-center gap-2 pointer-events-none">
                      <div className="w-12 h-12 rounded-full bg-indigo-500/20 flex items-center justify-center text-indigo-400 mb-2">
                        <CheckCircle className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-medium text-white truncate max-w-[200px]">{proteinA.name}</p>
                      <p className="text-xs text-neutral-400">{(proteinA.size / 1024).toFixed(1)} KB</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 pointer-events-none">
                      <div className="w-12 h-12 rounded-full bg-neutral-800 flex items-center justify-center text-neutral-400 group-hover:scale-110 transition-transform">
                        <UploadCloud className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-white">Upload Protein A</p>
                        <p className="text-xs text-neutral-500 mt-1">.pdb files only</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Protein B */}
                <div 
                  className={`relative group rounded-xl border-2 border-dashed transition-all duration-300 p-6 flex flex-col items-center justify-center text-center overflow-hidden
                    ${proteinB ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-neutral-700 hover:border-neutral-500 bg-neutral-900'}`}
                >
                  <input 
                    type="file" 
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        setProteinB(e.target.files[0]);
                      }
                    }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-50" 
                    title="Upload Protein B"
                  />
                  {proteinB ? (
                    <div className="flex flex-col items-center gap-2 pointer-events-none">
                      <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 mb-2">
                        <CheckCircle className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-medium text-white truncate max-w-[200px]">{proteinB.name}</p>
                      <p className="text-xs text-neutral-400">{(proteinB.size / 1024).toFixed(1)} KB</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 pointer-events-none">
                      <div className="w-12 h-12 rounded-full bg-neutral-800 flex items-center justify-center text-neutral-400 group-hover:scale-110 transition-transform">
                        <UploadCloud className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-white">Upload Protein B</p>
                        <p className="text-xs text-neutral-500 mt-1">.pdb files only</p>
                      </div>
                    </div>
                  )}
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
              <h2 className="text-xl font-medium mb-6 text-white flex items-center gap-2">
                Results
              </h2>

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
                <div className="flex-1 border-2 border-dashed border-indigo-500/20 rounded-xl flex flex-col items-center justify-center text-center p-8 bg-indigo-500/5">
                  <Loader2 className="w-10 h-10 text-indigo-400 animate-spin mb-6" />
                  <h3 className="text-lg font-medium text-white mb-2 animate-pulse">Running Neural Inference...</h3>
                  <p className="text-sm text-neutral-400">
                    Propagating graph features and aligning structures in SE(3).
                  </p>
                </div>
              )}

              {result && (
                <div className="flex-1 space-y-6 flex flex-col">
                  {/* Highlighted DockQ Card */}
                  <div className="bg-gradient-to-br from-indigo-500/10 to-purple-500/10 border border-indigo-500/20 rounded-xl p-8 flex flex-col items-center justify-center text-center relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-10">
                      <Activity className="w-32 h-32" />
                    </div>
                    <p className="text-sm font-medium text-indigo-300 tracking-wider uppercase mb-2">
                      Predicted DockQ Score
                    </p>
                    <h3 className="text-6xl font-bold text-white tracking-tighter">
                      {result.metrics.dockq_score.toFixed(3)}
                    </h3>
                    <p className="text-sm text-indigo-200 mt-4 max-w-sm">
                      {result.metrics.dockq_score >= 0.8 ? "High Quality" : result.metrics.dockq_score >= 0.49 ? "Medium Quality" : result.metrics.dockq_score >= 0.23 ? "Acceptable" : "Incorrect"} Predicted Quality
                    </p>
                  </div>

                  {/* Interactive 3D Viewer */}
                  <div className="pt-4 border-t border-white/10">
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
                          <td className="px-6 py-4 font-medium text-white">DockQ Score (Confidence)</td>
                          <td className="px-6 py-4 text-right font-mono">{result.metrics.dockq_score.toFixed(4)}</td>
                        </tr>
                        <tr className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-6 py-4 font-medium text-white">Center Displacement</td>
                          <td className="px-6 py-4 text-right font-mono">{result.metrics.displacement.toFixed(2)} Å</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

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
