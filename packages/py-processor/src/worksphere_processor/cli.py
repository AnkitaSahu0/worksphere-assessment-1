"""Safe CLI entry point for worksphere_processor."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date

from .models import ProcessingError, parse_iso_date
from .reporters import write_csv_summary_report, write_json_report
from .streaming import process_export_file


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="worksphere-process",
        description="Stream WorkSphere CSV/NDJSON task-activity exports into productivity and overdue reports.",
    )
    parser.add_argument("--input", required=True, help="Path to .csv or .ndjson export file")
    parser.add_argument("--as-of", dest="as_of", help="Reference date (YYYY-MM-DD) for overdue calculation")
    parser.add_argument("--json-out", dest="json_out", help="Output path for JSON productivity summary")
    parser.add_argument("--csv-out", dest="csv_out", help="Output path for CSV project summary")
    parser.add_argument("--overdue-out", dest="overdue_out", help="Streaming CSV path for overdue items")
    parser.add_argument(
        "--non-strict",
        action="store_true",
        help="Quarantine malformed rows instead of aborting on the first invalid record",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        as_of_date: date | None = (
            parse_iso_date(args.as_of, field_name="as_of") if args.as_of else None
        )
        report = process_export_file(
            args.input,
            as_of=as_of_date,
            strict=not args.non_strict,
            overdue_csv_path=args.overdue_out,
        )
        if args.json_out:
            write_json_report(report, args.json_out)
        if args.csv_out:
            write_csv_summary_report(report, args.csv_out)

        print(json.dumps(report.to_dict(), indent=2))
        return 0
    except ProcessingError as err:
        print(json.dumps({"error": err.to_dict()}), file=sys.stderr)
        return 2
    except Exception:
        print(
            json.dumps(
                {
                    "error": {
                        "code": "INTERNAL_PROCESSING_ERROR",
                        "message": "An unexpected processing error occurred.",
                    }
                }
            ),
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
