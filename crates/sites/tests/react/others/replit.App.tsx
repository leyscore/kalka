import { Route, Router as WouterRouter, Switch } from "wouter"
import { Footer } from "@/components/site/footer"
import { Header } from "@/components/site/header"
import { Lab } from "@/components/site/lab"
import About from "@/pages/about"
import Home from "@/pages/home"
import NotFound from "@/pages/not-found"

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/about" component={About} />
      <Route path="/lab">
        <Lab />
      </Route>
      <Route component={NotFound} />
    </Switch>
  )
}

function App() {
  return (
    <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <Header />
      <Router />
      <Footer />
    </WouterRouter>
  )
}

export default App
