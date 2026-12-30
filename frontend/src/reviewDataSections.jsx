import { reviewDataGroups } from './reviewNavigation.js'
import { reviewCalendars } from './tradeEvents.js'
import { hasFactorData } from './reviewFactorData.js'
import { hasZoneReactions } from './reviewZoneReactions.js'
import { reviewPrices } from './reviewPrices.js'
import ReviewFactorData from './ReviewFactorData.jsx'
import ReviewZoneReactions from './ReviewZoneReactions.jsx'
import { PriceContext } from './ReviewEvidence.jsx'
import { NewsContext, TechnicalContext, Counterargument } from './ReviewMarketContext.jsx'
import FormingObservation from './FormingObservation.jsx'
import TradeEventCard from './TradeEventCard.jsx'

// Build from the selected review, never the live chart or the current trade form.
export function reviewDataSections({ review, snapshot, sections, windows, overall, forming, market, independent }) {
  const byId = Object.fromEntries(sections.filter(Boolean).map(page => [page.id, page]))
  const calendars = reviewCalendars(review, snapshot)
  const { entry, trade } = snapshot
  const hasPlan = reviewPrices(snapshot).length > 0 || (trade
    ? trade.entry_at || trade.entry_reason || trade.entry_observations || snapshot.review_observations
    : entry?.observations)
  const plan = hasPlan && { label: trade ? 'Trade details & notes' : 'Setup details & notes',
    content: <PriceContext snapshot={snapshot} /> }
  const savedFactors = hasFactorData(review, snapshot)
  const technical = (topic, label, component) => market && {
    owner: 'market', label, title: label, component,
    view: TechnicalContext, props: { context: market, review, snapshot, topic },
  }
  return function dataFor(type) {
    const weighting = type === 'overall' ? overall?.weighting : null
    const weighted = weighting && !weighting.limitation
    const pages = {
      ...byId,
      changes: (type === 'strategy' || byId.changes?.content) && byId.changes,
      context: type === 'strategy' && byId.context ? byId.context : plan,
      factors: (savedFactors || weighted) && {
        label: 'Four factors', title: 'Four-factor strategy', component: 'latest',
        view: ReviewFactorData, props: { review, snapshot, windows },
      },
      reactions: hasZoneReactions(review, snapshot, weighting) && {
        label: 'Zone reactions', title: 'Zone reactions at the latest close', component: 'zones',
        view: ReviewZoneReactions, props: { review, snapshot, weighting, hasHistory: Boolean(byId.zones) },
      },
      structure: technical('structure', 'H4 structure', 'structure'),
      higher: technical('higher', 'Daily & weekly', 'daily'),
      volatility: technical('volatility', 'Volatility & range'),
      releases: market && { owner: 'market', label: 'Official releases',
        content: <NewsContext news={market.news} newsRead={type === 'market' ? market.newsRead : null}
          entryAt={trade?.entry_at} /> },
      calendar: calendars.length > 0 && { label: 'Scheduled events', content: <>
        <p className="rd-help">These schedules show what was on the calendar at each cutoff. Event timing adds no points.</p>
        {calendars.map(({ title, calendar }) => <TradeEventCard key={title} title={title} calendar={calendar} />)}
      </> },
      challenge: independent && { owner: 'market', label: 'Counterargument & blind spots',
        content: <Counterargument evidence={independent} /> },
      forming: forming && { owner: 'overall', label: 'Forming H4 candle', view: FormingObservation,
        props: { saved: forming, rules: trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set,
          cited: overall && review.result.overall_assessment.context_ids.includes('forming') } },
    }
    return reviewDataGroups(type, Boolean(trade), pages, weighting)
  }
}
