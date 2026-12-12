import Link from 'next/link';
import { useLanguage } from '../../context/LanguageContext';
import { useLocationFilter } from '../../context/LocationFilterContext';
import { useStockRecords, StockRecord } from '../../context/ReportsContext';
import { readStockDraft } from '../../utils/stockDraft';

export default function WorkerDashboard() {
  const { stockRecords: records, stockRecordsLoading: loading } = useStockRecords();
  const { language, t } = useLanguage();
  // The navbar already shows (and switches) the location, so this page does not repeat it.
  const { selectedLocationId } = useLocationFilter();

  const atLocation = records.filter(r => selectedLocationId === 'all' || r.locationId === selectedLocationId);
  const drafts = atLocation.filter(r => !r.isCompleted);
  const completed = atLocation.filter(r => r.isCompleted);

  const titleOf = (record: StockRecord) =>
    record.vendorName || record.vendor?.displayName || t(record.location?.name || 'Store Location');

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleString(language === 'es' ? 'es-US' : 'en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

  if (loading) {
    return (
      <div className="page-content-scroll worker-page" aria-busy="true">
        <div className="skeleton" style={{ width: '45%', height: '24px', flexShrink: 0 }} />
        {[0, 1, 2].map(i => (
          <div key={i} className="skeleton" style={{ height: '68px', flexShrink: 0, borderRadius: 'var(--radius-lg)' }} />
        ))}
      </div>
    );
  }

  return (
    <div className="page-content-scroll worker-page">
      <section>
        {drafts.length > 0 ? (
          <>
            <h1 className="worker-heading">
              {t('counts_to_do')} <span className="badge badge-amber">{drafts.length}</span>
            </h1>
            <div className="worker-list">
              {drafts.map(draft => (
                <Link key={draft.id} href={`/dashboard?recordId=${draft.id}`} className="worker-todo">
                  <span className="worker-row-text">
                    <span className="worker-row-title">{titleOf(draft)}</span>
                    <span className="worker-row-sub">{t('requested_at', { time: formatTime(draft.submittedAt) })}</span>
                  </span>
                  <span className="btn btn-primary">
                    {readStockDraft(draft.id) ? t('continue_count') : t('start_count')}
                  </span>
                </Link>
              ))}
            </div>
          </>
        ) : (
          <div className="worker-clear">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div>
              <h1 className="worker-heading">{t('all_caught_up')}</h1>
              <p>{t('no_pending_counts')}</p>
            </div>
          </div>
        )}
      </section>

      {completed.length > 0 && (
        <section>
          <h2 className="worker-heading worker-heading-sub">{t('submitted_heading')}</h2>
          <div className="worker-list worker-list-done">
            {completed.map(record => (
              <div key={record.id} className="worker-done">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
                </svg>
                <span className="worker-row-title">{titleOf(record)}</span>
                <span className="worker-row-sub">{formatTime(record.submittedAt)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
