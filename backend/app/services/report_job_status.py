"""Report and export job statuses: one place for the allowed values and their groups."""

QUEUED = "queued"
PROCESSING = "processing"
COMPLETED = "completed"
# Report is viewable and charged, but some sections failed (listed in section_results).
COMPLETED_WITH_WARNINGS = "completed_with_warnings"
FAILED = "failed"
CANCELLED = "cancelled"

ACTIVE = (QUEUED, PROCESSING)
TERMINAL = (COMPLETED, COMPLETED_WITH_WARNINGS, FAILED, CANCELLED)
# A report with these statuses has a manifest and can be opened and exported.
VIEWABLE = (COMPLETED, COMPLETED_WITH_WARNINGS)
# Failed and cancelled reports are free; a report with warnings is charged.
REFUNDABLE = (FAILED, CANCELLED)


def can_cancel(status: str, sections_done: int) -> bool:
    """Cancelling is for a report that has not really started: while it waits in the queue, or
    before its first section is generated. After that the data has been paid for, so the
    report runs to the end and is charged."""
    return status == QUEUED or (status == PROCESSING and not sections_done)


# Where a running job is (epsa_report_jobs.stage).
STAGE_FETCHING_DATA = "fetching_data"
STAGE_CAPTURING_MAPS = "capturing_maps"
STAGE_FINALIZING = "finalizing"
