"""Check an already-running HotelHub instance with one read-only request."""

import argparse
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--url",
        default=os.environ.get("HMS_URL", "http://localhost:8088"),
        help="base URL of the running app (default: HMS_URL or http://localhost:8088)",
    )
    args = parser.parse_args()
    endpoint = args.url.rstrip("/") + "/api/health"

    try:
        with urlopen(endpoint, timeout=5) as response:
            status = response.status
            data = json.load(response)
    except HTTPError as error:
        parser.exit(1, f"FAIL {endpoint}: HTTP {error.code}\n")
    except (URLError, TimeoutError, ValueError) as error:
        parser.exit(1, f"FAIL {endpoint}: {error}\n")

    if status != 200 or not isinstance(data, dict) or data.get("status") != "ok":
        parser.exit(1, f"FAIL {endpoint}: expected HTTP 200 with status 'ok'\n")

    print(f"PASS {endpoint} (API and database reachable)")


if __name__ == "__main__":
    main()
