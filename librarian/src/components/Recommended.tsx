import { notify } from '../../../shared/notifications';
import { responseError } from '../../../shared/api-errors';
import { useI18n } from '../../../shared/i18n';
import { Icon } from '../../../shared/Icon';
import { usePaginatedList } from './usePaginatedList';
import { readAPI, staffFetch } from './api';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Book, Recommended } from './types';
import { API_BASE_URL } from './types';
import SearchableSelectAsync from './SearchableSelectAsync';

interface SavedData {
  showForm?: boolean;
  selectedBookId?: string;
  searchQuery?: string;
}

interface Props {
  savedData: SavedData | null;
  onDataChange: (data: SavedData | null) => void;
}

// Recommended Section
const RecommendedSection = ({ savedData, onDataChange }: Props) => {
  const { locale, t } = useI18n();
  const [searchQuery, setSearchQuery] = useState(savedData?.searchQuery ?? '');
  const [showForm, setShowForm] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState('');
  const [deleteModal, setDeleteModal] = useState<{ isOpen: boolean; recommended: Recommended | null }>({ isOpen: false, recommended: null });
  const [actionLoading, setActionLoading] = useState(false);
  const actionAbortController = useRef<AbortController | null>(null);
  const hasLoadedRef = useRef(false);

  const {
    items: recommended, total: totalRecommended, loading, error, currentPage, setCurrentPage, reload: fetchRecommended,
  } = usePaginatedList<Recommended>('/recommended', 'recommendeds', 'total_count', searchQuery);
  const itemsPerPage = 20;
  const totalPages = Math.ceil(totalRecommended / itemsPerPage);

  useEffect(() => {
    return () => {
      if (actionAbortController.current) {
        actionAbortController.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (savedData && !hasLoadedRef.current) {
      if (savedData.showForm) setShowForm(true);
      if (savedData.selectedBookId) setSelectedBookId(savedData.selectedBookId);
      if (savedData.searchQuery) setSearchQuery(savedData.searchQuery);
      hasLoadedRef.current = true;
    }
  }, [savedData]);

  const fetchBooks = useCallback(async (search: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ search, limit: '50' });
    const { books = [] } = await readAPI<{ books?: Book[] }>(`/books?${params}`, { signal });
    return books.map(book => ({
      id: book.id,
      label: book.title,
      subtitle: `${book.author_ids?.map(a => a.name).join(', ') || t("No author")}${book.isbn ? ` | ISBN: ${book.isbn}` : ''}`
    }));
  }, [t]);

  const handleSave = async () => {
    if (!selectedBookId) {
      notify.error("Please select a book");
      return;
    }

    setActionLoading(true);
    actionAbortController.current = new AbortController();
    const signal = actionAbortController.current.signal;
    try {
      await readAPI('/recommended', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ book_id: selectedBookId }),
        signal
      });

      actionAbortController.current = null;
      handleCancelForm();
      fetchRecommended();
      notify.success("Book added to recommended successfully!");
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      console.error('Error adding recommended:', error);
      notify.failure(error, "Failed to add recommended book.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteModal.recommended) return;

    setActionLoading(true);
    actionAbortController.current = new AbortController();
    const signal = actionAbortController.current.signal;
    try {
      const response = await staffFetch(`${API_BASE_URL}/recommended/${deleteModal.recommended.id}`, {
        method: 'DELETE',
        signal
      });

      if (!response.ok) throw await responseError(response);

      actionAbortController.current = null;
      setDeleteModal({ isOpen: false, recommended: null });
      fetchRecommended();
      notify.success("Recommended book removed successfully!");
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      notify.failure(error, "Failed to remove recommended book. Please try again.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelForm = () => {
    if (actionAbortController.current) {
      actionAbortController.current.abort();
      actionAbortController.current = null;
    }
    setActionLoading(false);
    setShowForm(false);
    setSelectedBookId('');
    onDataChange(null);
  };

  const renderPagination = () => {
    if (totalPages <= 1) return null;

    const pages = [];
    const delta = 2;

    pages.push(
      <button
        key="prev"
        className="btn btn-outline-primary btn-sm me-1"
        onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
        disabled={currentPage === 1}
      >
        {t("« Prev")}
      </button>
    );

    let rangeStart = Math.max(1, currentPage - delta);
    let rangeEnd = Math.min(totalPages, currentPage + delta);

    if (currentPage <= delta + 1) {
      rangeEnd = Math.min(totalPages, delta * 2 + 2);
    }
    if (currentPage >= totalPages - delta) {
      rangeStart = Math.max(1, totalPages - delta * 2 - 1);
    }

    if (rangeStart > 1) {
      pages.push(
        <button
          key={1}
          className={`btn btn-sm me-1 ${1 === currentPage ? 'btn-primary' : 'btn-outline-primary'}`}
          onClick={() => setCurrentPage(1)}
        >
          1
        </button>
      );
      if (rangeStart > 2) {
        pages.push(<span key="ellipsis1" className="me-1 px-2">...</span>);
      }
    }

    for (let i = rangeStart; i <= rangeEnd; i++) {
      pages.push(
        <button
          key={i}
          className={`btn btn-sm me-1 ${i === currentPage ? 'btn-primary' : 'btn-outline-primary'}`}
          onClick={() => setCurrentPage(i)}
        >
          {i}
        </button>
      );
    }

    if (rangeEnd < totalPages) {
      if (rangeEnd < totalPages - 1) {
        pages.push(<span key="ellipsis2" className="me-1 px-2">...</span>);
      }
      pages.push(
        <button
          key={totalPages}
          className={`btn btn-sm me-1 ${totalPages === currentPage ? 'btn-primary' : 'btn-outline-primary'}`}
          onClick={() => setCurrentPage(totalPages)}
        >
          {totalPages}
        </button>
      );
    }

    pages.push(
      <button
        key="next"
        className="btn btn-outline-primary btn-sm"
        onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
        disabled={currentPage === totalPages}
      >
        {t("Next »")}
      </button>
    );

    return <div className="d-flex flex-wrap row-gap-2 justify-content-center align-items-center mt-4">{pages}</div>;
  };

  if (showForm) {
    return (
      <div>
        <div className="card shadow-sm">
          <div className="card-header bg-primary text-white">
            <h5 className="mb-0">{t("Add Recommended Book")}</h5>
          </div>
          <div className="card-body">
            <div className="mb-4">
              <SearchableSelectAsync
                label={t("Select Book")}
                required
                fetchOptions={fetchBooks}
                value={selectedBookId}
                onChange={(value) => setSelectedBookId(value as string)}
                placeholder={t("Type to search books...")}
                multiple={false}
              />
              <small className="text-muted">
                {t("Search by title, author, or ISBN. Only books not already recommended will be added.")}
              </small>
            </div>

            <div className="d-flex gap-2">
              <button
                className="btn btn-primary px-4"
                onClick={handleSave}
                disabled={actionLoading || !selectedBookId}
              >
                {actionLoading ? (
                  <>
                    <span className="spinner-border spinner-border-sm me-2"></span>
                    {t("Adding...")}
                  </>
                ) : (
                  t("Add to Recommended")
                )}
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary px-4"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCancelForm();
                }}
              >
                {t("Cancel")}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h3 className="mb-1">{t("Recommended Books")}</h3>
          <p className="text-muted mb-0">{t("Feature books on the homepage")}</p>
        </div>
        <button className="btn btn-primary d-flex align-items-center gap-2" onClick={() => setShowForm(true)}>
          <span aria-hidden="true">+</span>
          {t("Add Recommended Book")}
        </button>
      </div>

      {/* Search Card */}
      <div className="card mb-4 shadow-sm">
        <div className="card-header bg-light">
          <h6 className="mb-0">{t("Search Recommended Books")}</h6>
        </div>
        <div className="card-body">
          <input
            type="text"
            className="form-control"
            placeholder={t("Search by book title, author, or ISBN...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="alert alert-danger alert-dismissible" role="alert">
          <strong>{t("Error!")}</strong> {t("Could not load records.")}
        </div>
      )}

      {/* Recommended Books Grid */}
      <div className="card shadow-sm">
        <div className="card-header bg-white">
          <div className="row align-items-center">
            <div className="col">
              <h6 className="mb-0">{t("All Recommended Books")}</h6>
            </div>
            <div className="col-auto">
              <div className="d-flex gap-4 small text-muted">
                <span>{t("Total:")} <strong>{totalRecommended}</strong></span>
                {totalPages > 1 && <span>{t("Page {page} of {total}", { page: currentPage, total: totalPages })}</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center p-5">
              <div className="spinner-border text-primary" role="status">
                <span className="visually-hidden">{t("Loading...")}</span>
              </div>
              <p className="mt-3 text-muted">{t("Loading recommended books...")}</p>
            </div>
          ) : recommended.length === 0 ? (
            <div className="text-center p-5">
              <div className="text-muted mb-3" style={{ fontSize: '3rem' }}><Icon name="star" size={28} /></div>
              <h5>{t("No Recommended Books")}</h5>
              <p className="text-muted mb-4">
                {searchQuery
                  ? t("No books match your search query.")
                  : t("No books have been recommended yet.")
                }
              </p>
              {!searchQuery && (
                <button className="btn btn-primary" onClick={() => setShowForm(true)}>
                  {t("Add First Recommended Book")}
                </button>
              )}
            </div>
          ) : (
            <div className="row g-4 p-4">
              {recommended.map((rec) => (
                <div key={rec.id} className="col-md-4 col-lg-3">
                  <div className="card h-100 shadow-sm border-0">
                    {rec.book_id.cover_image_id?.url ? (
                      <img
                        src={rec.book_id.cover_image_id.url}
                        className="card-img-top"
                        alt={rec.book_id.title}
                        style={{ height: '280px', objectFit: 'cover' }}
                      />
                    ) : (
                      <div
                        className="card-img-top bg-light d-flex align-items-center justify-content-center"
                        style={{ height: '280px', fontSize: '4rem' }}
                      >
                        <Icon name="library" size={28} />
                      </div>
                    )}
                    <div className="card-body">
                      <h6 className="card-title fw-bold mb-2">{rec.book_id.title}</h6>
                      <p className="card-text text-muted small mb-2">
                        <strong>{t("By:")}</strong> {rec.book_id.author_ids?.map(a => a.name).join(', ') || t("Unknown")}
                      </p>
                      <p className="card-text text-muted small mb-3">
                        <strong>{t("ISBN:")}</strong> {rec.book_id.isbn}
                      </p>
                      <div className="d-flex justify-content-between align-items-center">
                        <small className="text-muted">
                          {t("Added")} {new Date(rec.created_at).toLocaleDateString(locale)}
                        </small>
                      </div>
                    </div>
                    <div className="card-footer bg-white border-0">
                      <button
                        className="btn btn-sm btn-outline-danger w-100"
                        onClick={() => setDeleteModal({ isOpen: true, recommended: rec })}
                      >
                        {t("Remove from Recommended")}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {renderPagination()}

      {/* Delete Confirmation Modal */}
      {deleteModal.isOpen && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1050 }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content shadow">
              <div className="modal-header border-0 pb-0">
                <h5 className="modal-title text-danger">{t("Confirm Remove")}</h5>
                <button type="button" className="btn-close" aria-label={t("Close")} onClick={() => setDeleteModal({ isOpen: false, recommended: null })}></button>
              </div>
              <div className="modal-body">
                <div className="text-center mb-3">
                  <div className="text-warning mb-3" style={{ fontSize: '3rem' }}><Icon name="warning" size={28} /></div>
                  <p className="mb-2">
                    {t("Remove “{title}” from recommended books?", { title: deleteModal.recommended?.book_id.title ?? "" })}
                  </p>
                  <p className="text-muted small">{t("This will no longer feature on the homepage.")}</p>
                </div>
              </div>
              <div className="modal-footer border-0 pt-0">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => setDeleteModal({ isOpen: false, recommended: null })}
                  disabled={actionLoading}
                >
                  {t("Cancel")}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleDelete}
                  disabled={actionLoading}
                >
                  {actionLoading ? (
                    <>
                      <span className="spinner-border spinner-border-sm me-2"></span>
                      {t("Removing...")}
                    </>
                  ) : (
                    t("Remove")
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RecommendedSection;
