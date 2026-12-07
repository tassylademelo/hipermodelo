#!/usr/bin/env python3
"""Monta o Hipermodelo em um único arquivo HTML autossuficiente.

Uso:  python build.py
Saída: dist/index.html (site do GitHub Pages) e dist/hipermodelo.html (cópia para uso offline)
"""
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'src'
DIST = ROOT / 'dist'


def main():
    version = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
    template = (SRC / 'index.template.html').read_text(encoding='utf-8')
    css = (SRC / 'doc.css').read_text(encoding='utf-8').strip()
    runtime = (SRC / 'doc-runtime.js').read_text(encoding='utf-8').strip()
    engine = (SRC / 'engine.js').read_text(encoding='utf-8').replace('__VERSION__', version)
    intro_css = (SRC / 'intro.css').read_text(encoding='utf-8').strip()
    intro_html = (SRC / 'intro.html').read_text(encoding='utf-8').strip()

    # o motor e o runtime ficam dentro de <script>: não podem conter o fechamento da tag
    for name, text in (('engine.js', engine), ('doc-runtime.js', runtime)):
        if '</script' in text.lower():
            raise SystemExit(f'{name} contém "</script": use "<\\/script>"')
    if '</style' in css.lower():
        raise SystemExit('doc.css contém "</style"')

    html = (template.replace('/*__INTRO_CSS__*/', intro_css)
                    .replace('<!--__INTRO_HTML__-->', intro_html)
                    .replace('/*__DOC_CSS__*/', css)
                    .replace('/*__DOC_JS__*/', runtime)
                    .replace('/*__ENGINE__*/', engine)
                    .replace('__VERSION__', version))
    DIST.mkdir(exist_ok=True)
    (DIST / 'index.html').write_text(html, encoding='utf-8')
    shutil.copyfile(DIST / 'index.html', DIST / 'hipermodelo.html')
    print(f'Hipermodelo {version} → {DIST / "index.html"} ({len(html):,} bytes)')


if __name__ == '__main__':
    main()
