// Index only explicit IDs returned in this review. Required citations still count
// as references. Neither Python score inputs nor mentions in prose imply one.
export function inputReferences(result) {
  const facts = new Map(), conditions = new Map(), premise = new Map()
  const contexts = new Map(), reports = new Map(), rules = new Map()
  function add(index, ids, assessment, label) {
    if (!Array.isArray(ids)) return
    for (const id of new Set(ids)) {
      if (typeof id !== 'string' || !id.trim()) continue
      if (!index.has(id)) index.set(id, [])
      index.get(id).push({ assessment, label })
    }
  }

  add(facts, result?.supporting_facts, 'strategy', 'Support')
  add(facts, result?.conflicting_facts, 'strategy', 'Conflict')
  add(facts, result?.change_facts, 'strategy', 'Change since entry')
  add(facts, result?.context_facts, 'strategy', 'Context')
  add(conditions, result?.watch_conditions, 'strategy', 'Watch')
  add(conditions, result?.invalidation_conditions, 'strategy', 'Invalidation')
  if (Array.isArray(result?.premise_checks)) {
    result.premise_checks.forEach((check, i) =>
      add(premise, check?.evidence_ids, 'strategy', 'Premise check ' + (i + 1)))
  }

  const market = result?.independent_review
  add(facts, market?.perspective?.fact_ids, 'market', 'Perspective')
  add(facts, market?.counterargument?.fact_ids, 'market', 'Counterargument')
  if (Array.isArray(market?.blind_spots)) {
    market.blind_spots.forEach((spot, i) =>
      add(facts, spot?.fact_ids, 'market', 'Blind spot ' + (i + 1)))
  }
  add(conditions, [market?.check_id], 'market', 'Follow-up check')
  // Despite the field name, news_read cites official reports, not catalog facts.
  add(reports, market?.news_read?.fact_ids, 'market', 'Official releases')

  const overall = result?.overall_assessment
  const advisory = overall?.second_opinion
  add(facts, overall?.fact_ids, 'overall', 'Verdict explanation')
  add(contexts, overall?.context_ids, 'overall', 'Verdict explanation')
  add(facts, advisory?.fact_ids, 'overall', 'Second opinion')
  add(contexts, advisory?.context_ids, 'overall', 'Second opinion')
  add(rules, advisory?.rule_ids, 'overall', 'Second opinion')
  return { facts, conditions, premise, contexts, reports, rules }
}
