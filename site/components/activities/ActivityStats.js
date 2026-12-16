/**
 * Activity Stats Component
 *
 * Row of summary cards shown above an activity list.
 *
 * @module components/activities/ActivityStats
 */

/**
 * @param {Object} props
 * @param {{ label: string, value: string|number }[]} props.stats
 * @returns {JSX.Element}
 */
export default function ActivityStats({ stats }) {
  return (
    <section className="act-stats" aria-label="Summary">
      {stats.map(({ label, value }) => (
        <div key={label} className="act-stat">
          <strong className="act-stat__value">{value}</strong>
          <span className="act-stat__label">{label}</span>
        </div>
      ))}
    </section>
  );
}
