import urllib.request
import urllib.parse
from urllib.error import HTTPError
import json
import mimetypes
import os

def post_multipart(url, fields, files):
    boundary = '----------Boundary123'
    body = []
    for key, value in fields.items():
        body.append('--' + boundary)
        body.append(f'Content-Disposition: form-data; name="{key}"')
        body.append('')
        body.append(value)
    for key, filename in files.items():
        body.append('--' + boundary)
        body.append(f'Content-Disposition: form-data; name="{key}"; filename="{os.path.basename(filename)}"')
        body.append('Content-Type: application/octet-stream')
        body.append('')
        with open(filename, 'rb') as f:
            body.append(f.read().decode('utf-8'))
    body.append('--' + boundary + '--')
    body.append('')
    data = '\r\n'.join(body).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
    try:
        res = urllib.request.urlopen(req)
        print(res.read().decode('utf-8'))
    except HTTPError as e:
        print(e.read().decode('utf-8'))

post_multipart('http://127.0.0.1:8000/dock', {'receptor_chains': 'A,B', 'ligand_chains': 'C'}, {'protein_a': 'frontend/public/1A2K_r_u.pdb', 'protein_b': 'frontend/public/1A2K_l_u.pdb', 'protein_bound': 'frontend/public/1A2K_b.pdb'})
