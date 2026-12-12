'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReports } from '../../context/ReportsContext';
import { StockDraftValues, clearStockDraft, readStockDraft, writeStockDraft } from '../../utils/stockDraft';

interface StockTakeFormProps {
  recordId: string;
  onClose: () => void;
  onSuccess?: () => void;
}

interface ProductType {
  id: string;
  name: string;
  color?: string | null;
}

/** Quantities are kept as typed text: '' means "not counted yet", '0' means "counted, none left". */
interface FormItem extends StockDraftValues {
  itemId: string;
  displayName: string;
  spanishName?: string;
  note?: string;
  baseUnitName: string;
  displayUnitName: string;
  /** Two boxes (e.g. cases + loose units), or one when both units are the same thing. */
  hasTwoUnits: boolean;
  productType?: ProductType | null;
}

type Zone = 'boh' | 'foh';

const SUBMITTER_NAME_STORAGE_KEY = 'shawarmaguys_stock_submitter_name';

const ZONE_FIELDS: Record<Zone, { secondary: keyof StockDraftValues; base: keyof StockDraftValues }> = {
  boh: { secondary: 'backSecondary', base: 'backBase' },
  foh: { secondary: 'frontSecondary', base: 'frontBase' },
};

const toNumber = (text: string) => Number.parseFloat(text) || 0;

/** Keep digits and one decimal point; phones set to Spanish type a comma. */
const cleanQuantity = (text: string) => {
  const [whole, ...rest] = text.replace(/,/g, '.').replace(/[^\d.]/g, '').split('.');
  return rest.length > 0 ? `${whole}.${rest.join('')}` : whole;
};

const isZoneCounted = (item: FormItem, zone: Zone) =>
  item[ZONE_FIELDS[zone].secondary] !== '' || item[ZONE_FIELDS[zone].base] !== '';

const isCounted = (item: FormItem) => isZoneCounted(item, 'boh') || isZoneCounted(item, 'foh');

export default function StockTakeForm({ recordId, onClose, onSuccess }: StockTakeFormProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [locationName, setLocationName] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [isCompleted, setIsCompleted] = useState(false);
  const [bohEnabled, setBohEnabled] = useState(true);
  const [formItems, setFormItems] = useState<FormItem[]>([]);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  // Fixed when the filter is tapped, so a row does not vanish while its number is being typed.
  const [uncountedIds, setUncountedIds] = useState<Set<string>>(new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [zone, setZone] = useState<Zone>('boh');
  const [showSubmitterModal, setShowSubmitterModal] = useState(false);
  const [submitterName, setSubmitterName] = useState('');
  const [submitterNameError, setSubmitterNameError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { language, t } = useLanguage();
  const { refreshAll } = useReports();

  useEffect(() => {
    if (recordId) {
      loadRecordDetails();
    }
  }, [recordId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      setSubmitterName(localStorage.getItem(SUBMITTER_NAME_STORAGE_KEY) || '');
    } catch {
      setSubmitterName('');
    }
  }, []);

  // Keep unsent numbers on the device until the count is submitted.
  useEffect(() => {
    if (loading || success || isCompleted || formItems.length === 0) return;
    const counted = formItems.filter(isCounted);
    if (counted.length === 0) {
      clearStockDraft(recordId);
      return;
    }
    writeStockDraft(recordId, Object.fromEntries(counted.map(i => [i.itemId, {
      backSecondary: i.backSecondary,
      backBase: i.backBase,
      frontSecondary: i.frontSecondary,
      frontBase: i.frontBase,
    }])));
  }, [formItems, loading, success, isCompleted, recordId]);

  const loadRecordDetails = async () => {
    setLoading(true);
    setError('');
    try {
      const detailedRecord = await api.stockRecords.get(recordId);
      const completed = detailedRecord.isCompleted || false;
      setLocationName(detailedRecord.location?.name || 'Store Location');
      setVendorName(detailedRecord.vendor?.displayName || detailedRecord.vendor?.name || '');
      setIsCompleted(completed);
      const isBoh = detailedRecord.location?.bohEnabled !== false;
      setBohEnabled(isBoh);
      setZone(isBoh ? 'boh' : 'foh');

      const draft = completed ? null : readStockDraft(recordId);
      // Open counts are created with zeros, which are placeholders rather than real counts.
      const toText = (value: unknown) => {
        const num = Number(value) || 0;
        return num === 0 && !completed ? '' : String(num);
      };

      const initialItems: FormItem[] = (detailedRecord.items || []).map((ri: any) => {
        const baseUnit: string = ri.item?.baseUnitName || '';
        const displayUnit: string = ri.item?.displayUnitName || '';
        const values: StockDraftValues = draft?.[ri.itemId] ?? {
          backSecondary: toText(ri.secondaryQuantity),
          backBase: toText(ri.basicQuantity),
          frontSecondary: toText(ri.frontSecondaryQuantity),
          frontBase: toText(ri.frontBasicQuantity),
        };
        // "Case" + "Case" at 1:1 is one unit, so ask once, unless an earlier count used both boxes.
        const sameUnit =
          (Number(ri.item?.multiplier) || 1) === 1 &&
          displayUnit.trim().toLowerCase() === baseUnit.trim().toLowerCase();
        const secondaryInUse = toNumber(values.backSecondary) > 0 || toNumber(values.frontSecondary) > 0;
        return {
          ...values,
          itemId: ri.itemId,
          displayName: ri.item?.displayName || 'Unknown Item',
          spanishName: ri.item?.spanishName,
          note: ri.item?.note,
          baseUnitName: baseUnit,
          displayUnitName: displayUnit,
          hasTwoUnits: Boolean(displayUnit) && (!sameUnit || secondaryInUse),
          productType: ri.item?.productType || null,
        };
      });
      setFormItems(initialItems);
    } catch (err: any) {
      setError(err.message || 'Failed to load stock record details.');
    } finally {
      setLoading(false);
    }
  };

  const updateItem = (itemId: string, field: keyof StockDraftValues, val: string) => {
    const cleaned = cleanQuantity(val);
    setFormItems(prev => prev.map(item => (item.itemId === itemId ? { ...item, [field]: cleaned } : item)));
  };

  const scrollListToTop = () => listRef.current?.scrollTo({ top: 0 });

  const closeSearch = () => {
    setSearchQuery('');
    setSearchOpen(false);
  };

  const goToZone = (next: Zone) => {
    if (next === zone) return;
    setZone(next);
    // A filter left on from the other area would hide items that still need counting here.
    setSelectedCategoryFilter('all');
    closeSearch();
    scrollListToTop();
  };

  const selectFilter = (filter: string) => {
    if (filter === 'uncounted') {
      setUncountedIds(new Set(formItems.filter(i => !isCounted(i)).map(i => i.itemId)));
    }
    setSelectedCategoryFilter(filter);
    scrollListToTop();
  };

  const reviewUncounted = () => {
    setShowSubmitterModal(false);
    closeSearch();
    selectFilter('uncounted');
  };

  const focusNextQuantity = (current: HTMLInputElement) => {
    const inputs = Array.from(listRef.current?.querySelectorAll<HTMLInputElement>('.stock-qty-input') ?? []);
    const next = inputs[inputs.indexOf(current) + 1];
    if (next) next.focus();
    else current.blur();
  };

  const handleSubmit = async () => {
    const trimmedSubmitterName = submitterName.trim();
    if (!trimmedSubmitterName) {
      setSubmitterNameError(t('enter_name_error'));
      return;
    }

    setSubmitting(true);
    setError('');
    setSubmitterNameError('');
    try {
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(SUBMITTER_NAME_STORAGE_KEY, trimmedSubmitterName);
        } catch {
          // Local persistence is best-effort
        }
      }

      const payloadItems = formItems.map(item => ({
        itemId: item.itemId,
        basicQuantity: bohEnabled ? toNumber(item.backBase) : 0,
        secondaryQuantity: bohEnabled ? toNumber(item.backSecondary) : 0,
        frontBasicQuantity: toNumber(item.frontBase),
        frontSecondaryQuantity: toNumber(item.frontSecondary),
      }));

      await api.stockRecords.complete(recordId, {
        items: payloadItems,
        submitterName: trimmedSubmitterName,
      });
      clearStockDraft(recordId);
      refreshAll().catch(() => { });
      setSuccess(true);
      setShowSubmitterModal(false);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to submit stock recording.');
      setShowSubmitterModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRequest = () => {
    setSubmitterNameError('');
    setShowSubmitterModal(true);
  };

  // ─── Loading ─────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="stock-form" aria-busy="true">
        <div className="stock-head">
          <div className="skeleton" style={{ width: '55%', height: '34px' }} />
          <div className="skeleton" style={{ width: '100%', height: '42px' }} />
        </div>
        <div className="stock-list">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="stock-row">
              <div className="skeleton" style={{ flex: 1, height: '20px' }} />
              <div className="skeleton" style={{ width: '76px', height: '44px' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ─── Thank You Screen ─────────────────────────────────────────────────────────
  if (success) {
    return (
      <div className="card animate-fade-up stock-done" style={{ padding: '56px 32px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
        <div style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          background: 'radial-gradient(ellipse at center, rgba(16,185,129,0.08) 0%, transparent 70%)',
          pointerEvents: 'none'
        }} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '28px', position: 'relative', zIndex: 1 }}>
          {/* Animated checkmark */}
          <div style={{
            width: '80px', height: '80px', borderRadius: '50%',
            backgroundColor: 'var(--success-subtle)',
            border: '2px solid rgba(16,185,129,0.3)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--success)',
            animation: 'pulse 2s infinite'
          }}>
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" style={{ width: 40, height: 40 }}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {t('thank_you')}
            </h1>
            <p style={{ fontSize: '1rem', color: 'var(--text-secondary)', maxWidth: '380px', margin: '0 auto', lineHeight: 1.6 }}>
              {t('stock_submitted_success', { location: t(locationName, undefined, locationName) })}
            </p>
            {vendorName && (
              <p style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)', margin: 0 }}>
                {t('vendor_label')}: <strong>{t(vendorName, undefined, vendorName)}</strong>
              </p>
            )}
          </div>

          {isAuthenticated ? (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => router.replace('/dashboard')}>
              {t('back_to_counts')}
            </button>
          ) : (
            <div style={{
              padding: '16px 24px',
              backgroundColor: 'var(--success-subtle)',
              border: '1px solid rgba(16,185,129,0.2)',
              borderRadius: 'var(--radius-lg)',
              display: 'flex', alignItems: 'center', gap: '12px',
              maxWidth: '380px', width: '100%'
            }}>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" style={{ width: 20, height: 20, color: 'var(--success)', flexShrink: 0 }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
              </svg>
              <p style={{ fontSize: '0.8125rem', color: 'var(--success)', margin: 0, lineHeight: 1.5, textAlign: 'left' }}>
                {t('close_window_notice')}
              </p>
            </div>
          )}

          <p style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', margin: 0 }}>
            {t('submitted_at', { time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}
          </p>
        </div>
      </div>
    );
  }

  // ─── Derived list state ───────────────────────────────────────────────────────
  const nameOf = (item: FormItem) =>
    language === 'es' && item.spanishName ? item.spanishName : t(item.displayName, undefined, item.displayName);

  const total = formItems.length;
  const countedTotal = formItems.filter(isCounted).length;
  const uncountedTotal = total - countedTotal;
  const uncategorizedTotal = formItems.filter(i => !i.productType).length;

  const categories = Array.from(
    new Map(
      formItems
        .map(i => i.productType)
        .filter((pt): pt is ProductType => Boolean(pt))
        .map(pt => [pt.id, pt])
    ).values()
  );

  const filters: { id: string; label: string; count: number; color?: string | null }[] = [
    { id: 'all', label: t('filter_all'), count: total },
    { id: 'uncounted', label: t('uncounted_filter'), count: uncountedTotal },
  ];
  // A single category covering every item would be the same list as "All".
  if (categories.length > 1 || (categories.length === 1 && uncategorizedTotal > 0)) {
    for (const c of categories) {
      filters.push({
        id: c.id,
        label: t(c.name, undefined, c.name),
        count: formItems.filter(i => i.productType?.id === c.id).length,
        color: c.color,
      });
    }
    if (uncategorizedTotal > 0) {
      filters.push({ id: 'none', label: t('uncategorized'), count: uncategorizedTotal });
    }
  }

  const q = searchQuery.trim().toLowerCase();
  const displayedItems = formItems
    .filter(item => {
      if (selectedCategoryFilter === 'uncounted') {
        if (!uncountedIds.has(item.itemId)) return false;
      } else if (selectedCategoryFilter === 'none') {
        if (item.productType) return false;
      } else if (selectedCategoryFilter !== 'all' && item.productType?.id !== selectedCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return [item.displayName, item.spanishName, item.note, item.productType?.name]
        .some(text => (text || '').toLowerCase().includes(q));
    })
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' }));

  // ─── Item row ─────────────────────────────────────────────────────────────────
  const renderQuantity = (item: FormItem, field: keyof StockDraftValues, unit: string) => (
    <input
      type="text"
      inputMode="decimal"
      enterKeyHint="next"
      autoComplete="off"
      value={item[field]}
      onChange={e => updateItem(item.itemId, field, e.target.value)}
      onFocus={e => e.target.select()}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          focusNextQuantity(e.currentTarget);
        }
      }}
      className={`stock-qty-input ${item[field] !== '' ? 'is-filled' : ''}`}
      placeholder="–"
      aria-label={`${nameOf(item)}, ${unit}`}
    />
  );

  const renderItemRow = (item: FormItem) => {
    const { secondary, base } = ZONE_FIELDS[zone];
    const baseUnit = t(item.baseUnitName, undefined, item.baseUnitName);
    const displayUnit = t(item.displayUnitName, undefined, item.displayUnitName);
    const note = item.note?.trim();

    return (
      <div key={item.itemId} className="stock-row">
        <div className="stock-row-text">
          <span className="stock-row-name">
            {item.productType?.color && (
              <span className="stock-dot" style={{ backgroundColor: item.productType.color }} title={item.productType.name} />
            )}
            {nameOf(item)}
          </span>
          {!item.hasTwoUnits && <span className="stock-unit">{baseUnit}</span>}
          {note && <span className="stock-row-note">{t(note, undefined, note)}</span>}
        </div>

        {item.hasTwoUnits ? (
          <div className="stock-qty-pair">
            <div className="stock-qty">
              {renderQuantity(item, secondary, displayUnit)}
              <span className="stock-unit">{displayUnit}</span>
            </div>
            <span className="stock-plus" aria-hidden="true">+</span>
            <div className="stock-qty">
              {renderQuantity(item, base, baseUnit)}
              <span className="stock-unit">{baseUnit}</span>
            </div>
          </div>
        ) : (
          <div className="stock-qty">{renderQuantity(item, base, baseUnit)}</div>
        )}
      </div>
    );
  };

  const searchIcon = (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
    </svg>
  );

  const canGoBackToBoh = bohEnabled && zone === 'foh';

  // ─── Main form ────────────────────────────────────────────────────────────────
  return (
    <div className={`stock-form stock-zone-${zone}`}>
      <div className="stock-head">
        {/* What is being counted, and how far along it is */}
        <div className="stock-title">
          <div className="navbar-logo stock-title-logo">SG</div>
          <div className="stock-title-text">
            <h1>{t(vendorName || locationName, undefined, vendorName || locationName)}</h1>
            <p>
              {[vendorName && t(locationName, undefined, locationName), !bohEnabled && t('foh')].filter(Boolean).join(' · ')}
            </p>
          </div>
          {total > 0 && (
            <div className="stock-progress-label" role="img" aria-label={t('items_recorded', { count: countedTotal, total })}>
              <strong>{countedTotal}</strong>/{total}
            </div>
          )}
        </div>
        <div className="stock-progress" aria-hidden="true">
          <span style={{ width: total > 0 ? `${(countedTotal / total) * 100}%` : 0 }} />
        </div>

        {isCompleted && <p className="stock-notice">{t('audit_already_submitted')}</p>}

        {error && <div className="alert alert-error" role="alert">{error}</div>}

        {bohEnabled && (
          <div className="stock-tabs">
            {(['boh', 'foh'] as Zone[]).map(z => {
              const zoneCount = formItems.filter(i => isZoneCounted(i, z)).length;
              return (
                <button
                  key={z}
                  type="button"
                  aria-pressed={z === zone}
                  onClick={() => goToZone(z)}
                  className={`stock-tab stock-zone-${z} ${z === zone ? 'is-active' : ''}`}
                >
                  <span className="stock-dot" />
                  {t(z)}
                  {zoneCount > 0 && <span className="stock-count">{zoneCount}</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Search and filters share one row */}
        {total > 0 && (searchOpen ? (
          <div className="stock-search">
            {searchIcon}
            <input
              type="text"
              enterKeyHint="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t('search_items_placeholder')}
              aria-label={t('search_items_placeholder')}
              autoFocus
            />
            <button type="button" onClick={closeSearch} aria-label={t('clear_search')}>✕</button>
          </div>
        ) : (
          <div className="stock-filters">
            <button
              type="button"
              className="stock-chip stock-chip-icon"
              onClick={() => {
                setSelectedCategoryFilter('all');
                setSearchOpen(true);
              }}
              aria-label={t('search')}
            >
              {searchIcon}
            </button>
            <div className="stock-filters-scroll">
              {filters.map(f => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={selectedCategoryFilter === f.id}
                  onClick={() => selectFilter(f.id)}
                  className={`stock-chip ${selectedCategoryFilter === f.id ? 'is-active' : ''}`}
                >
                  {f.color && <span className="stock-dot" style={{ backgroundColor: f.color }} />}
                  {f.label} <span className="stock-count">{f.count}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="stock-list" ref={listRef}>
        {total === 0 && !error && <p className="stock-empty">{t('no_items_assigned')}</p>}
        {total > 0 && displayedItems.length === 0 && (
          <div className="stock-empty">
            <p>{q ? t('no_items_match', { query: searchQuery.trim() }) : t('all_recorded')}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                closeSearch();
                setSelectedCategoryFilter('all');
              }}
            >
              {t('show_all_items')}
            </button>
          </div>
        )}
        {displayedItems.map(renderItemRow)}
      </div>

      {/* Bottom bar, within thumb reach */}
      <div className="stock-actions">
        <button
          type="button"
          onClick={canGoBackToBoh ? () => goToZone('boh') : onClose}
          className="btn btn-secondary stock-back"
          aria-label={canGoBackToBoh ? t('back') : t('cancel')}
        >
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" style={{ width: 20, height: 20 }} aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d={canGoBackToBoh ? 'M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18' : 'M6 18L18 6M6 6l12 12'}
            />
          </svg>
        </button>
        {zone === 'boh' ? (
          <button type="button" onClick={() => goToZone('foh')} disabled={total === 0} className="btn btn-primary stock-next">
            {t('next_foh')}
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" style={{ width: 18, height: 18 }} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
            </svg>
          </button>
        ) : (
          <button type="button" onClick={handleSubmitRequest} disabled={submitting || total === 0} className="btn btn-primary">
            {submitting ? t('submitting') : t('submit_stock_count')}
          </button>
        )}
      </div>

      {showSubmitterModal && (
        <div className="modal-backdrop">
          <div className="modal-panel modal-panel-sm" style={{ maxWidth: '380px' }}>
            <button
              type="button"
              onClick={() => setShowSubmitterModal(false)}
              className="modal-close"
              aria-label={t('close')}
              disabled={submitting}
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" style={{ width: 16, height: 16 }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            <div className="modal-header">
              <h2>{t('submit_stock_count')}</h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div>
                <label className="label" htmlFor="stock-submitter-name">{t('submitted_by_label')}</label>
                <input
                  id="stock-submitter-name"
                  type="text"
                  required
                  value={submitterName}
                  onChange={(e) => {
                    setSubmitterName(e.target.value);
                    setSubmitterNameError('');
                  }}
                  className="input stock-name-input"
                  autoComplete="name"
                  autoFocus
                  maxLength={120}
                />
              </div>

              {uncountedTotal > 0 && (
                <div className="stock-uncounted">
                  <span>{t('uncounted_notice', { count: uncountedTotal })}</span>
                  <button type="button" onClick={reviewUncounted} disabled={submitting}>{t('review_uncounted_btn')}</button>
                </div>
              )}

              {submitterNameError && (
                <div className="alert alert-error">
                  {submitterNameError}
                </div>
              )}

              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => setShowSubmitterModal(false)}
                  className="btn btn-secondary"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={submitting}
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={submitting}
                >
                  {submitting ? t('submitting') : t('submit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
