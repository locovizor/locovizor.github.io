"""Собрать локальные ресурсы в один HTML без зависимостей."""
from pathlib import Path
import re
root = Path(__file__).resolve().parent
html = (root / 'index.html').read_text(encoding='utf-8')
html = re.sub(r'<link rel="stylesheet" href="([^"]+)"([^>]*)>', lambda m: '<style'+m[2]+'>'+ (root/m[1]).read_text(encoding='utf-8')+'</style>', html)
html = re.sub(r'<script src="([^"]+)"([^>]*)></script>', lambda m: '<script'+m[2]+'>'+ (root/m[1]).read_text(encoding='utf-8')+'</script>', html)
(root/'LocoVizor_standalone.html').write_text(html, encoding='utf-8')
print('LocoVizor_standalone.html')
