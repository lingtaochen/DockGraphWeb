import requests

files = {
    'protein_a': open('frontend/public/1A2K_r_u.pdb', 'rb'),
    'protein_b': open('frontend/public/1A2K_l_u.pdb', 'rb'),
    'protein_bound': open('frontend/public/1A2K_b.pdb', 'rb')
}
data = {
    'receptor_chains': 'A,B',
    'ligand_chains': 'C'
}
response = requests.post('http://127.0.0.1:8000/dock', files=files, data=data)
print(response.json())
