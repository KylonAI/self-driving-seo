#!/usr/bin/env python3
"""AI Overview citations: which Google searches show an AI Overview that cites a site.

  # 1. The request for dataforseo.google.domain.ranked_keywords, and the most it can cost
  python3 ai_overviews.py request --domain example.com --brand example --limit 1000
  # 2. The saved responses, as the body for the App's POST /api/ai-overviews
  python3 ai_overviews.py payload example.com=own.json rival.com=rival.json

Searches holding a brand term are left out at the source, so nobody pays for them.
"""
import argparse
import json
import sys
import unicodedata

PER_CALL, PER_ROW = 0.012, 0.00012


def plain(text):
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))


def brand_terms(domain, brands):
    """The names given, else the first word of the domain. At most 8: the source's filter limit."""
    terms = []
    for name in brands or [domain.split(".")[0].split("-")[0]]:
        name = " ".join(name.lower().replace("%", " ").replace("_", " ").split())
        for form in (name, plain(name)):
            if len(form) > 1 and form not in terms:
                terms.append(form)
    # A term that contains a shorter one is already covered by it.
    return [t for t in terms if not any(o != t and o in t for o in terms)][:8]


def request(domain, brands, limit):
    filters = []
    for term in brand_terms(domain, brands):
        filters += (["and"] if filters else []) + [["keyword_data.keyword", "not_like", f"%{term}%"]]
    body = {
        "target": domain, "location_code": 2840, "language_code": "en", "item_types": ["ai_overview_reference"],
        "limit": limit, "order_by": ["keyword_data.keyword_info.search_volume,desc"],
    }
    if filters:
        body["filters"] = filters if len(filters) > 1 else filters[0:1]
    return {"estimateUsd": round(PER_CALL + PER_ROW * limit, 5), "body": [body]}


def read_response(domain, raw):
    start = raw.find("{")
    if start < 0:
        raise ValueError(f"{domain}: the response has no JSON.")
    data, _ = json.JSONDecoder().raw_decode(raw[start:])
    task = (data.get("tasks") or [{}])[0]
    if data.get("status_code") != 20000 or task.get("status_code") != 20000:
        raise ValueError(f"{domain}: the source answered {task.get('status_message') or data.get('status_message') or 'an error'}.")
    result = (task.get("result") or [None])[0]
    if result is None:  # a missing result is not the same as zero citations
        raise ValueError(f"{domain}: the source returned no result.")
    if result.get("total_count") is None:
        raise ValueError(f"{domain}: the source returned no total.")
    rows = []
    for item in result.get("items") or []:
        keyword = item.get("keyword_data") or {}
        cited = (item.get("ranked_serp_element") or {}).get("serp_item") or {}
        if not keyword.get("keyword") or not cited.get("url"):
            continue
        rows.append({
            "keyword": keyword["keyword"], "volume": (keyword.get("keyword_info") or {}).get("search_volume"),
            "url": cited["url"], "title": cited.get("title"), "passage": (cited.get("text") or "")[:400] or None,
            "position": cited.get("rank_group"), "seenAt": (keyword.get("serp_info") or {}).get("last_updated_time"),
        })
    return {"domain": domain, "total": result["total_count"], "rows": rows}, data.get("cost")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    ask = sub.add_parser("request")
    ask.add_argument("--domain", required=True)
    ask.add_argument("--brand", action="append", help="Repeat for each brand name or spelling")
    ask.add_argument("--limit", type=int, default=300, choices=range(1, 1001), metavar="1-1000")
    pay = sub.add_parser("payload")
    pay.add_argument("files", nargs="+", metavar="domain=response.json")
    args = parser.parse_args(argv)
    if args.command == "request":
        print(json.dumps(request(args.domain, args.brand, args.limit), ensure_ascii=False))
        return 0
    domains = []
    try:
        for pair in args.files:
            domain, _, path = pair.partition("=")
            with open(path, encoding="utf-8") as f:
                entry, cost = read_response(domain, f.read())
            domains.append(entry)
            print(f"{domain}: {entry['total']} searches, {len(entry['rows'])} read, reported cost ${cost}", file=sys.stderr)
    except (OSError, ValueError) as err:
        print(f"failed: {err}", file=sys.stderr)
        return 2
    print(json.dumps({"domains": domains}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
