#!/usr/bin/env bash
# Runs a test with the Firebase emulators and the real AI server function. The keys are made up and work only with the stand-ins.
set -e; cd "$(dirname "$0")/.."; F=../functions; trap 'rm -f $F/.env.demo-gks $F/.secret.local' EXIT
echo 'TEST_PROVIDER_URLS={"gemini":"http://127.0.0.1:8899/gemini","claude":"http://127.0.0.1:8899/claude","openai":"http://127.0.0.1:8899/openai/v1"}' > $F/.env.demo-gks
printf 'GEMINI_API_KEY=good\nANTHROPIC_API_KEY=good\nOPENAI_API_KEY=none\n' > $F/.secret.local
npx firebase emulators:exec --config ../firebase.json --project demo-gks --only auth,firestore,functions "$1"
