import { useI18n } from '../../../shared/i18n';

export default function UniversityBrand() {
    const { t } = useI18n();
    return (
        <div className="staff-brand">
            <img className="staff-university-logo" src={`${import.meta.env.BASE_URL}branding/oxus-university-logo.png`}
                alt="OXUS University" width="1920" height="541" />
            <span className="staff-brand-divider" aria-hidden="true" />
            <span className="staff-brand-product">{t('Library administration')}</span>
        </div>
    );
}
