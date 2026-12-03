import { useEffect } from 'react';
import { useI18n } from '../../shared/i18n';
import { BrowserRouter, Routes, Route } from "react-router-dom";
import "./App.css";
import Categories from "./components/Categories";
import Main from "./components/Main";
import Navigation from "./components/Navigation";
import ReaderProvider from './components/ReaderProvider';
import ReaderLogin from './components/ReaderLogin';
import ReaderSetup from './components/ReaderSetup';
import ReaderAccount from './components/ReaderAccount';
import ErrorBoundary from "./components/ErrorBoundary";

function App() {
  const { t } = useI18n();
  useEffect(() => {
    document.title = t('Catalog page title');
  }, [t]);
  return (
    <ErrorBoundary t={t}>
      <BrowserRouter>
        <ReaderProvider>
        <div className="app">
          <Navigation />
          <main className="page-content">
            <ErrorBoundary t={t}>
              <Routes>
                <Route path="/" element={<Main />} />
                <Route path="/categories" element={<Categories />} />
                <Route path="/login" element={<ReaderLogin />} />
                <Route path="/account/setup" element={<ReaderSetup />} />
                <Route path="/account" element={<ReaderAccount />} />
              </Routes>
            </ErrorBoundary>
          </main>
        </div>
      </ReaderProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;