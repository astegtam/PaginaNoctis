"""Recompute the release pins using the upstream npm packuments and tarballs.
Run from the repository root with Python 3.12. This check is optional and online.
"""
import base64, concurrent.futures, hashlib, io, json, pathlib, sys, tarfile, urllib.request
from pathlib import Path
def get(url):
    with urllib.request.urlopen(url,timeout=80) as r:
        return r.read()
def artifact(name,version,member):
    origin='https://registry.npmjs.org/'
    dist=json.loads(get(origin+name+'/'+version))['dist']
    if not dist['tarball'].startswith(origin): raise ValueError(name)
    raw=get(dist['tarball'])
    integrity='sha512-'+base64.b64encode(hashlib.sha512(raw).digest()).decode()
    if integrity!=dist['integrity']: raise ValueError(name+' package hash')
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as package:
        body=package.extractfile('package/'+member).read()
    return body,integrity
def model(code):
    path='4.0.0_best_int/'+code+'.traineddata.gz'
    data,integrity=artifact('@tesseract.js-data/'+code,'1.0.0',path)
    return code,{'size':len(data),'sha256':hashlib.sha256(data).hexdigest(),'integrity':integrity}
if __name__=='__main__':
    pins=json.loads(Path('desktop/ocr-pins.json').read_text())
    with concurrent.futures.ThreadPoolExecutor(4) as executor:
        for code,entry in executor.map(model,pins):
            if entry!=pins[code]: raise ValueError(code)
            print('OK',code)
    english=Path('web/vendor/ocr/eng.traineddata.gz').read_bytes()
    if hashlib.sha256(english).hexdigest()!=pins['eng']['sha256']:raise ValueError('bundled English')
    data,_=artifact('dompurify','3.5.2','dist/purify.es.mjs')
    if data!=Path('web/vendor/purify.mjs').read_bytes():raise ValueError('DOMPurify')
    print('OK DOMPurify')
