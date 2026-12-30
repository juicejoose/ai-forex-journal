"""Use the same post-cutoff data that is already loaded for the setup chart."""
from market.assessment_outcomes import assessment_outcome


def setup_outcome(snapshot, context):
    return assessment_outcome(snapshot["entry"]["direction"], snapshot["cutoff_at"],
                              snapshot["reference_price"], context)
