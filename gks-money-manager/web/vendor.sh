#!/usr/bin/env bash
# Fetches the open-source parts in public/ai/files and public/ai/llm again, in the fixed versions this app was tested with.
# They are kept in the project, so this is needed only to update them. Licences: public/ai/LICENSES.txt
set -euo pipefail
out=$(cd "$(dirname "$0")/public/ai" && pwd) && work=$(mktemp -d) && cd "$work"
npm pack --silent pdfjs-dist@6.5.438 tesseract.js@7.0.0 tesseract.js-core@7.0.0 fflate@0.8.4 core-js@3.52.0 @wllama/wllama@4.1.0 katex@0.19.5 @tesseract.js-data/eng@1.0.0 @tesseract.js-data/kor@1.0.0 @tesseract.js-data/nep@1.0.0
for f in *.tgz; do mkdir "${f%.tgz}" && tar -xzf "$f" --strip-components=1 -C "${f%.tgz}"; done
f="$out/files"; mkdir -p "$f"/{cmaps,fonts,wasm} "$out/llm"
# Compiled for older Android WebViews too (Chrome 83 and newer). Needs "npm install" in this folder first.
for n in pdf pdf.worker; do "$out/../../node_modules/.bin/esbuild" pdfjs-dist-*/legacy/build/$n.min.mjs --target=chrome83 --minify --format=esm --log-level=warning --legal-comments=inline --outfile="$f/$n.min.mjs"; done
cp pdfjs-dist-*/cmaps/{Adobe-Korea1,KSC,UniKS}*.bcmap "$f/cmaps/"
cp pdfjs-dist-*/standard_fonts/{Foxit{Fixed,FixedBold,Serif,SerifBold,Symbol,Dingbats}.pfb,LiberationSans-{Regular,Bold}.ttf} "$f/fonts/"
cp pdfjs-dist-*/wasm/{jbig2,openjpeg,qcms_bg}.wasm "$f/wasm/"
cp tesseract.js-7*/dist/{tesseract,worker}.min.js "$f/"
cp tesseract.js-core-*/tesseract-core{,-simd}-lstm.wasm.js "$f/"
for l in eng kor nep; do cp tesseract.js-data-$l-*/4.0.0_best_int/$l.traineddata.gz "$f/"; done
cp fflate-*/umd/index.js "$f/fflate.js"
echo "require('./$(ls -d core-js-*/)actual')" > older.in.js
"$out/../../node_modules/.bin/esbuild" older.in.js --bundle --minify --target=chrome83 --log-level=warning --outfile="$f/older.js"
printf "// For older browsers: first the missing functions, then the PDF reader.\nimport './older.js';\nimport './pdf.worker.min.mjs';\n" > "$f/pdf.worker.older.mjs"
cp wllama-wllama-*/esm/index.min.js "$out/llm/wllama.js"; cp wllama-wllama-*/esm/wasm/wllama.wasm "$out/llm/"
mkdir -p "$out/katex/fonts"; cp katex-*/dist/katex.min.js "$out/katex/"; cp katex-*/dist/fonts/*.woff2 "$out/katex/fonts/"
# Only the woff2 fonts are kept; every supported browser reads them.
sed -E 's/,url\([^)]*\.(woff|ttf)\) format\("[a-z]*"\)//g' katex-*/dist/katex.min.css > "$out/katex/katex.min.css"
rm -rf "$work"; echo "Updated $out"
