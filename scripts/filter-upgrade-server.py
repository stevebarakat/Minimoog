from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import pathlib,threading,sys,json,os
repo=pathlib.Path(__file__).resolve().parent.parent;old=sys.argv[1];new=repo/'dist'
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(new if a[2].new else pathlib.Path(old)/'dist'),**kw)
 def do_POST(self):
  if self.path=='/__reset': self.server.new=False;self.server.fail=False
  elif self.path=='/__fail': self.server.fail=True
  elif self.path=='/__unfail': self.server.fail=False
  else: self.server.new=True
  self.send_response(200);self.end_headers()
 def do_GET(self):
  if self.server.fail and self.path.split('?')[0].endswith('.wasm'):
   self.send_response(503);self.end_headers();return
  if self.path.split('?')[0]=='/sw.js' and self.server.legacy and not self.server.new:
   self.send_response(200);self.send_header('Content-Type','application/javascript');self.end_headers();self.wfile.write((repo/'scripts/fixtures/legacy-sw.js').read_bytes());return
  super().do_GET()
 def end_headers(self):
  self.send_header('Cache-Control','no-store')
  if os.environ.get('SECURITY_CHECK')=='1':
   authority=repo/'vercel.json' if self.server.new else pathlib.Path(old)/'vercel.json'
   for rule in json.loads(authority.read_text())['headers']:
    for header in rule['headers']:self.send_header(header['key'],header['value'])
  super().end_headers()
 def log_message(self,*a):pass
first_port=int(sys.argv[2]) if len(sys.argv)>2 else 5198
for port,legacy in [(first_port,False),(first_port+1,True)]:
 s=ThreadingHTTPServer(('127.0.0.1',port),Handler);s.new=False;s.fail=False;s.legacy=legacy;threading.Thread(target=s.serve_forever,daemon=True).start()
threading.Event().wait()
