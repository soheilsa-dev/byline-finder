#!/usr/bin/env bash
# MyBib benchmark via its normal web page (agent-browser, no API calls). Usage: bash bench/run-mybib.sh
S=mybib-1c12e18f412c; A="agent-browser --session $S"; OUT=bench/results-mybib.tsv
ref() { $A snapshot -i -c 2>/dev/null | grep -m1 -e "$1" | sed -E 's/.*\[ref=(e[0-9]+)\].*/@\1/'; }
: > $OUT; i=0
while read -r url; do
  i=$((i+1))
  $A open https://www.mybib.com/tools/mla-citation-generator >/dev/null 2>&1; $A wait 2500 >/dev/null
  $A click "$(ref 'button "MLA 9"')" >/dev/null 2>&1
  $A fill "$(ref 'textbox "Website citation search"')" "$url" >/dev/null 2>&1
  $A click "$(ref 'button "Cite"')" >/dev/null 2>&1; $A wait 8000 >/dev/null
  opt=$(ref '- option')
  if [ -z "$opt" ]; then printf "%s\t%s\tNO RESULT\n" "$i" "$url" >> $OUT; continue; fi
  card=$($A snapshot -i -c 2>/dev/null | grep -m1 -- '- option' | sed -E 's/.*option "([^"]*)".*/\1/')
  $A click "$opt" >/dev/null 2>&1; $A wait 4000 >/dev/null
  # citation = text after "Copy it now", minus the in-text line (journal citations render as several fragments)
  cit=$($A snapshot 2>/dev/null | grep -A20 "Copy it now" | grep 'StaticText "' | grep -v -e "Copy it now" -e "In-text" | sed -E 's/.*StaticText "(.*)"/\1/' | head -6 | tr '\n' ' ')
  printf "%s\t%s\t%s\t%s\n" "$i" "$url" "$card" "$cit" >> $OUT
  echo "$i done"
done < bench/urls.txt
