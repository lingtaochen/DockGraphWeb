import torch
import numpy as np
from pathlib import Path
from Bio.PDB import PDBParser, PDBIO, Structure, Model
from scipy.spatial.distance import cdist

_AA_PROPS = {
    'ALA': [0,0,0], 'ARG': [0,1,0], 'ASN': [0,0,0], 'ASP': [0,0,1],
    'CYS': [0,0,0], 'GLN': [0,0,0], 'GLU': [0,0,1], 'GLY': [0,0,0],
    'HIS': [0,1,0], 'ILE': [1,0,0], 'LEU': [1,0,0], 'LYS': [0,1,0],
    'MET': [1,0,0], 'PHE': [1,0,0], 'PRO': [0,0,0], 'SER': [0,0,0],
    'THR': [0,0,0], 'TRP': [1,0,0], 'TYR': [1,0,0], 'VAL': [1,0,0],
}
_AA_IDX = {aa: i for i, aa in enumerate(sorted(_AA_PROPS))}

def _extract(pdb_path, chains=None):
    s = PDBParser(QUIET=True).get_structure('p', pdb_path)
    coords, oh, props = [], [], []
    for ch in next(s.get_models()):
        if chains and ch.id not in chains: continue
        for r in ch:
            if r.id[0] != ' ' or 'CA' not in r: continue
            coords.append(r['CA'].get_coord())
            o = [0.0]*20
            if r.resname in _AA_IDX: o[_AA_IDX[r.resname]] = 1.0
            oh.append(o)
            props.append(_AA_PROPS.get(r.resname, [0,0,0]))
    c = np.array(coords, dtype=np.float32)
    nf = np.concatenate([c, np.array(oh, np.float32), np.array(props, np.float32)], 1)
    dm = cdist(c, c)
    i, j = np.where((dm < 8.0) & (dm > 0))
    return {'coords': c, 'node_features': nf, 'edges': np.stack([i, j])}

def _chains(pdb):
    s = PDBParser(QUIET=True).get_structure('s', pdb)
    return [c.id for c in next(s.get_models()).get_chains()]

def _write(rec_pdb, lig_pdb, pred, rc, lc, out):
    parser = PDBParser(QUIET=True)
    ns = Structure.Structure('pred'); nm = Model.Model(0); ns.add(nm)
    
    final_rec_chains = []
    for ch in next(parser.get_structure('r', rec_pdb).get_models()):
        if rc is None or ch.id in rc: 
            nm.add(ch.copy())
            final_rec_chains.append(ch.id)
            
    ci = 0
    final_lig_chains = []
    for ch in next(parser.get_structure('l', lig_pdb).get_models()):
        if lc and ch.id not in lc: continue
        nc = ch.copy()
        for r in nc:
            if r.id[0]!=' ' or 'CA' not in r: continue
            if ci >= len(pred): break
            d = pred[ci] - r['CA'].get_vector().get_array()
            for a in r: a.set_coord(a.get_coord() + d)
            ci += 1
        if nm.has_id(nc.id):
            for x in 'XYZWVU':
                if not nm.has_id(x): nc.id = x; break
        nm.add(nc)
        final_lig_chains.append(nc.id)
        
    io = PDBIO(); io.set_structure(ns); io.save(str(out))
    return final_rec_chains, final_lig_chains

def _apply_transform(coords, rotation, translation):
    angle = torch.norm(rotation)
    if angle < 1e-6:
        R = torch.eye(3, device=coords.device)
    else:
        ax = rotation / angle
        K = torch.zeros(3, 3, device=coords.device)
        K[0,1], K[0,2] = -ax[2], ax[1]
        K[1,0], K[1,2] = ax[2], -ax[0]
        K[2,0], K[2,1] = -ax[1], ax[0]
        R = torch.eye(3, device=coords.device) + torch.sin(angle)*K + (1-torch.cos(angle))*K@K
    return coords @ R.t() + translation.unsqueeze(0)


class DockGraphModel:
    def __init__(self, model_path):
        self.device = 'cuda' if torch.cuda.is_available() else 'cpu'
        self.model = torch.jit.load(str(model_path), map_location=self.device)
        self.model.eval()

    def predict(self, receptor_pdb, ligand_pdb, output_pdb, bound_pdb=None, rec_chains=None, lig_chains=None):
        import sys
        import os
        sys.path.append(os.path.join(os.path.dirname(__file__), '..', 'DockGraph', 'scripts'))
        from step6_evaluate import compute_fnat, compute_lrmsd, compute_irmsd, compute_dockq, capri_quality
        from step7_predict import extract_bound_ligand_coords

        rec_chains = _chains(receptor_pdb) if rec_chains is None else rec_chains
        lig_chains = _chains(ligand_pdb) if lig_chains is None else lig_chains
        
        rf = _extract(receptor_pdb, rec_chains)
        lf = _extract(ligand_pdb, lig_chains)
        
        rd = {k: torch.tensor(v, dtype=torch.float32 if v.dtype==np.float32 else torch.long).to(self.device)
              for k, v in [('node_features',rf['node_features']),('edge_index',rf['edges']),('coords',rf['coords'])]}
        ld = {k: torch.tensor(v, dtype=torch.float32 if v.dtype==np.float32 else torch.long).to(self.device)
              for k, v in [('node_features',lf['node_features']),('edge_index',lf['edges']),('coords',lf['coords'])]}

        with torch.no_grad():
            rot, trans, conf = self.model(rd, ld)
            pc = _apply_transform(ld['coords'], rot, trans)

        pn = pc.cpu().numpy()
        displacement = np.linalg.norm(pn.mean(0) - lf['coords'].mean(0))
        
        final_rec, final_lig = _write(receptor_pdb, ligand_pdb, pn, rec_chains, lig_chains, output_pdb)
        
        evaluation = None
        if bound_pdb:
            native_lig_coords = extract_bound_ligand_coords(bound_pdb, lig_chains)
            n = min(len(pn), len(native_lig_coords))
            print(f"n={n}, lig_chains={lig_chains}, pn={len(pn)}, bound_pdb={bound_pdb}")
            if n > 0:
                pred_lig = pn[:n]
                native_lig = native_lig_coords[:n]
                pred_rec = rf['coords']
                native_rec = rf['coords']
                
                fnat = compute_fnat(pred_rec, pred_lig, native_rec, native_lig)
                lrmsd = compute_lrmsd(pred_rec, pred_lig, native_rec, native_lig)
                irmsd = compute_irmsd(pred_rec, pred_lig, native_rec, native_lig)
                dockq = compute_dockq(irmsd, lrmsd, fnat)
                quality = capri_quality(dockq)
                
                evaluation = {
                    "dockq": float(dockq),
                    "fnat": float(fnat),
                    "irmsd": float(irmsd),
                    "lrmsd": float(lrmsd),
                    "quality": quality,
                    "acceptable_plus": bool(dockq >= 0.23)
                }

        return {
            "confidence": float(conf.item()),
            "displacement": float(displacement),
            "receptor_chains": final_rec,
            "ligand_chains": final_lig,
            "evaluation": evaluation
        }
