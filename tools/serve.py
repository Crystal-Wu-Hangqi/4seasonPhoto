# 本地开发服务器：和 python -m http.server 一样，只是让浏览器每次都回来问文件有没有变，
# 这样改了图片或代码，普通刷新就能看到，不会被缓存卡住。
# 用法：python3 tools/serve.py [端口]
import os, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
port = int(sys.argv[1]) if len(sys.argv) > 1 else 5178
class Server(ThreadingHTTPServer):
    request_queue_size = 128          # 默认只排 5 个，页面一次要十几张图时会被拒掉几张
    daemon_threads = True

Server(('', port), Handler).serve_forever()
