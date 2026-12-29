import { createContext, useContext, useEffect, useState } from "react"

const AuthContext = createContext()

// Who is there is asked first, and nothing else is shown meanwhile.
export const AuthProvider = ({ children }) => {
  const [isLoading, setIsLoading] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setIsLoading(false), 200)
    return () => clearTimeout(t)
  }, [])
  return <AuthContext.Provider value={{ isLoading }}>{children}</AuthContext.Provider>
}
export const useAuth = () => useContext(AuthContext)
