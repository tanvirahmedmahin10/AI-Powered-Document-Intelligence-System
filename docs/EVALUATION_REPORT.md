# Evaluation Report (Actual Measured Metrics)

Generated: 2026-12-19T16:56:09.165Z
Extraction Mode: Google AI Studio (gemma-4-26b-a4b-it)

## Summary Metrics
- **Total Documents Evaluated**: 6 (5 valid + 1 intentionally corrupted)
- **Overall Document Success Rate**: 3/6 (50.0%)
- **Valid Document Success Rate**: 3/5 (60.0%)
- **Overall Failure Rate**: 3/6 (50.0%) — 1/1 corrupted file(s) safely caught
- **Field-Level Extraction Accuracy**: 18/18 (100.0%)
- **Average Processing Time**: 3183 ms

## Per-Document Results
| Document | Type | Outcome | Time | Field Accuracy / Notes |
|---|---|---|---|---|
| digital-invoice-1.pdf | PDF | Success | 17338 ms | 6/6 (100.0%) |
| digital-invoice-2.pdf | PDF | Failed | 658 ms | {"error":{"code":503,"message":"This model is currently expe |
| ledger.xlsx | XLSX | Success | 8 ms | 6/6 (100.0%) |
| export.csv | CSV | Success | 2 ms | 6/6 (100.0%) |
| scanned-receipt.png | PNG | Failed | 1090 ms | {"error":{"code":503,"message":"This model is currently expe |
| corrupted.pdf | PDF | Expected Failure (Caught) | 2 ms | Invalid PDF structure. |
