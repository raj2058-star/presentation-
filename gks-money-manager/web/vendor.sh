#!/usr/bin/env bash
# Fetches the open-source parts in public/ai/files and public/ai/llm again, in the fixed versions this app was tested with.
# They are kept in the project, so this is needed only to update them. Licences: public/ai/LICENSES.txt
set -euo pipefail
out=$(cd "$(dirname "$0")/public/ai" && pwd) && work=$(mktemp -d) && cd "$work"
npm pack --silent pdfjs-dist@6.5.438 tesseract.js@7.0.0 tesseract.js-core@7.0.0 fflate@0.8.4 @wllama/wllama@4.1.0 @tesseract.js-data/eng@1.0.0 @tesseract.js-data/kor@1.0.0 @tesseract.js-data/nep@1.0.0
for f in *.tgz; do mkdir "${f%.tgz}" && tar -xzf "$f" --strip-components=1 -C "${f%.tgz}"; done
f="$out/files"; mkdir -p "$f"/{cmaps,fonts,wasm} "$out/llm"
cp pdfjs-dist-*/legacy/build/pdf{,.worker}.min.mjs "$f/"
cp pdfjs-dist-*/cmaps/{Adobe-Korea1,KSC,UniKS}*.bcmap "$f/cmaps/"
cp pdfjs-dist-*/standard_fonts/{Foxit{Fixed,FixedBold,Serif,SerifBold,Symbol,Dingbats}.pfb,LiberationSans-{Regular,Bold}.ttf} "$f/fonts/"
cp pdfjs-dist-*/wasm/{jbig2,openjpeg,qcms_bg}.wasm "$f/wasm/"
cp tesseract.js-7*/dist/{tesseract,worker}.min.js "$f/"
cp tesseract.js-core-*/tesseract-core{,-simd}-lstm.wasm.js "$f/"
for l in eng kor nep; do cp tesseract.js-data-$l-*/4.0.0_best_int/$l.traineddata.gz "$f/"; done
cp fflate-*/umd/index.js "$f/fflate.js"
cp wllama-wllama-*/esm/index.min.js "$out/llm/wllama.js"; cp wllama-wllama-*/esm/wasm/wllama.wasm "$out/llm/"
rm -rf "$work"; echo "Updated $out"
