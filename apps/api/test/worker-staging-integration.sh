#!/usr/bin/env bash
set -euo pipefail

# No operational writes are issued. Existing auth/context middleware may sync the test user's profile/invitation state.
if [[ -f ".staging.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".staging.env"
  set +a
fi

required=(API_BASE_URL SUPABASE_ACCESS_TOKEN BUSINESS_ID STORE_ID OTHER_BUSINESS_ID OTHER_STORE_ID OTHER_BUSINESS_STORE_ID)
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required setting: $name (copy .staging.env.example to .staging.env)"
    exit 2
  fi
done

BASE="${API_BASE_URL%/}"
AUTH="Authorization: Bearer $SUPABASE_ACCESS_TOKEN"
BUSINESS="X-Business-Id: $BUSINESS_ID"
STORE="X-Store-Id: $STORE_ID"

request() {
  local expected="$1" label="$2" path="$3"
  shift 3
  local code
  code=$(curl --silent --show-error --output /tmp/ai-bos-worker-staging-response.json \
    --write-out '%{http_code}' "$@" "$BASE$path")
  case "$expected" in
    2xx) [[ "$code" =~ ^2[0-9][0-9]$ ]] ;;
    denied) [[ "$code" == "403" || "$code" == "404" ]] ;;
    401) [[ "$code" == "401" ]] ;;
    *) [[ "$code" == "$expected" ]] ;;
  esac || {
    echo "FAIL $label: expected $expected, received HTTP $code"
    cat /tmp/ai-bos-worker-staging-response.json
    exit 1
  }
  echo "PASS $label (HTTP $code)"
}

request 2xx "health" "/health"
request 2xx "authenticated profile" "/auth/me" -H "$AUTH"
request 2xx "business context" "/business-context" -H "$AUTH" -H "$BUSINESS" -H "$STORE"
request 2xx "product catalogue read" "/products" -H "$AUTH" -H "$BUSINESS" -H "$STORE"
request 2xx "inventory balances read" "/inventory/balances" -H "$AUTH" -H "$BUSINESS" -H "$STORE"
request 2xx "daily report read" "/reports/daily-summary" -H "$AUTH" -H "$BUSINESS" -H "$STORE"
request 401 "missing bearer rejected" "/products" -H "$BUSINESS" -H "$STORE"
request denied "cross-store isolation" "/business-context" -H "$AUTH" -H "$BUSINESS" -H "X-Store-Id: $OTHER_STORE_ID"
request denied "cross-business isolation" "/business-context" -H "$AUTH" -H "X-Business-Id: $OTHER_BUSINESS_ID" -H "X-Store-Id: $OTHER_BUSINESS_STORE_ID"

echo "All staging API and tenant-isolation checks passed (no operational writes)."
