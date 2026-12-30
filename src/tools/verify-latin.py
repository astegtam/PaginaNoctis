"""Optional online provenance check for the Latin recognizer. Requires PyYAML."""
import gzip, base64, hashlib, io, json, tarfile, urllib.request
from pathlib import Path
import yaml

def get(url):
    with urllib.request.urlopen(url,timeout=75) as response:
        return response.read()

def check(value,expected,name):
    if value!=expected:
        raise ValueError(name)
    print("OK",name)

root=Path("desktop/ort")
repo='PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx'
revision='89d3a50e2c27e2e7cceeab0e944c25c807d5db4f'
pin=json.loads(Path('desktop/latin-pin.json').read_text())
source=f'https://huggingface.co/{repo}/resolve/{revision}/'
meta=json.loads(get(f'https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true'))
check(meta['sha'],revision,'revision')
check(meta['cardData']['license'],'apache-2.0','model license')
check(source+'inference.onnx',pin['url'],'download URL')
file=next(entry for entry in meta['siblings'] if entry['rfilename']=='inference.onnx')
check(file['lfs']['sha256'],pin['sha256'],'upstream LFS hash')
data=get(pin['url'])
check(len(data),pin['size'],'size')
check(hashlib.sha256(data).hexdigest(),pin['sha256'],'model bytes')
config=get(source+'inference.yml')
check(hashlib.sha256(config).hexdigest(),'0bbe984570f597af3638e50bdf2e8276f3ab26a61966096538b3b0d1849f5c84','config')
check(['']+yaml.safe_load(config)['PostProcess']['character_dict']+[' '],json.loads((root/'latin.json').read_text()),'CTC alphabet')
package=get('https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz')
check(base64.b64encode(hashlib.sha512(package).digest()).decode(),'5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==','npm integrity')
with tarfile.open(fileobj=io.BytesIO(package),mode='r:gz') as archive:
    for name in ['ort.wasm.min.mjs','ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs']:
        expected=archive.extractfile('package/dist/'+name).read()
        if name=='ort-wasm-simd-threaded.mjs':
            expected=expected.replace(b'initial:256,maximum:65536,shared:!0',b'initial:256,maximum:1536,shared:!0')
        data=gzip.decompress((root/(name+'.gz')).read_bytes()) if name.endswith('.wasm') else (root/name).read_bytes()
        check(expected,data,name)
