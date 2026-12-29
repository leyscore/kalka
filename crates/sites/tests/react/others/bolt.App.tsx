import { useEffect, useState } from 'react';
import { Footer } from './components/site/footer';
import { Header } from './components/site/header';
import { Lab } from './components/site/lab';
import About from './pages/About';
import Home from './pages/Home';

function App() {
  const [currentPage, setCurrentPage] = useState(window.location.pathname);

  useEffect(() => {
    const go = () => setCurrentPage(window.location.pathname);
    window.addEventListener('popstate', go);
    return () => window.removeEventListener('popstate', go);
  }, []);

  const renderPage = () => {
    switch (currentPage) {
      case '/about':
        return <About />;
      case '/lab':
        return <Lab />;
      default:
        return <Home />;
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <Header />
      {renderPage()}
      <Footer />
    </div>
  );
}

export default App;
