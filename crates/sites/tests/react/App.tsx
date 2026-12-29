import { BrowserRouter, Route, Routes } from "react-router-dom"
import { Footer } from "@/components/site/footer"
import { Header } from "@/components/site/header"
import About from "./pages/About"
import Index from "./pages/Index"
import { Lab } from "@/components/site/lab"

const App = () => (
  <BrowserRouter>
    <Header />
    <Routes>
      <Route path="/" element={<Index />} />
      <Route path="/about" element={<About />} />
      <Route path="/lab" element={<Lab />} />
    </Routes>
    <Footer />
  </BrowserRouter>
)

export default App
