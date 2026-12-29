import { Footer } from "@/components/site/footer"
import { Header } from "@/components/site/header"

export default function Layout({ children, currentPageName }) {
  return (
    <div className="min-h-screen" data-page={currentPageName}>
      <Header />
      {children}
      <Footer />
    </div>
  )
}
