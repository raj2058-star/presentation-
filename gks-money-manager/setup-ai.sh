#!/usr/bin/env bash
# Installs the online AI server into your own Firebase project. Run it in Google Cloud Shell:  bash setup-ai.sh YOUR-PROJECT-ID
# It saves your API keys in Google Secret Manager and publishes the server and the web app. It changes no sign-in setting and no record.
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${1:-}"
[ -n "$PROJECT" ] || { echo "Usage: bash setup-ai.sh YOUR-PROJECT-ID"; exit 1; }
[[ "$PROJECT" =~ ^[a-z][a-z0-9-]{4,29}$ ]] || { echo "“$PROJECT” is not a Firebase project ID."; exit 1; }
FB=(npx --yes firebase-tools@14 --project "$PROJECT")
echo "Project: $PROJECT"
"${FB[@]}" functions:list >/dev/null 2>&1 || "${FB[@]}" projects:list >/dev/null 2>&1 || { echo "Sign in first with the Google account that owns the project:  npx firebase-tools@14 login --no-localhost"; exit 1; }
echo "This needs the Blaze plan. Without it Google refuses the installation and nothing changes."
for entry in "GEMINI_API_KEY|Google Gemini (aistudio.google.com/apikey)" "ANTHROPIC_API_KEY|Anthropic Claude (platform.claude.com)" "OPENAI_API_KEY|OpenAI (platform.openai.com/api-keys)"; do
  name="${entry%%|*}"; label="${entry#*|}"; there=no
  "${FB[@]}" functions:secrets:get "$name" 2>/dev/null </dev/null | grep -qi enabled && there=yes
  if [ "$there" = yes ]; then hint="Enter = keep the saved key"; else hint="Enter = not now"; fi
  read -r -s -p "$label key ($hint, or type none to switch it off): " key </dev/tty; echo
  key="$(printf %s "$key" | tr -d '[:space:]')"
  if [ -z "$key" ]; then [ "$there" = yes ] && { echo "  kept"; continue; }; key=none; fi
  # Handed over through a pipe, so the key is never in a file, on the command line or in the shell history.
  printf %s "$key" | "${FB[@]}" functions:secrets:set "$name" --data-file=- --force >/dev/null
  [ "$key" = none ] && echo "  not used" || echo "  saved"
done
unset key
(cd functions && npm ci --omit=dev --no-audit --no-fund)
"${FB[@]}" deploy --only functions:gks,hosting --force
echo; echo "Done. Open the app, go to Settings, AI providers, and press Check connections."
