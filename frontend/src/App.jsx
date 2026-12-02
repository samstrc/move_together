// Planned work is tracked in GitHub Issues:
// https://github.com/samstrc/move_together/issues

import { Navigate, Route, Routes } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import PublicLayout from './layouts/PublicLayout.jsx'
import AppLayout from './layouts/AppLayout.jsx'
import Home from './pages/Home.jsx'
import Login from './pages/Login.jsx'
import Signup from './pages/Signup.jsx'
import Dashboard from './pages/Dashboard.jsx'
import SharedList from './pages/SharedList.jsx'
import Budget from './pages/Budget.jsx'
import Dolly from './pages/Dolly.jsx'
import Group from './pages/Group.jsx'
import NewGroup from './pages/NewGroup.jsx'
import DollyShopping from './pages/DollyShopping.jsx'
import Profile from './pages/Profile.jsx'
import NotFound from './pages/NotFound.jsx'
import './App.css'

// Maps each URL to a page. Pages nested inside a layout route are drawn
// inside that layout's <Outlet />.
function App() {
  return (
    <Routes>
      {/* Public pages: top navbar + footer */}
      <Route element={<PublicLayout />}>
        {/* The iOS app skips the marketing page: straight to your dashboard
            (which sends you to log in first if you aren't). */}
        <Route path="/" element={Capacitor.isNativePlatform() ? <Navigate to="/dashboard" replace /> : <Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
      </Route>

      {/* Logged-in pages: sidebar on the left */}
      <Route element={<AppLayout />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/items" element={<SharedList />} />
        <Route path="/budget" element={<Budget />} />
        <Route path="/assistant" element={<Dolly />} />
        <Route path="/group" element={<Group />} />
        {/* Not in the sidebar: reached from "Start a new group." on the Group page */}
        <Route path="/group/new" element={<NewGroup />} />
        {/* Not in the sidebar: Dolly shopping for a new group's list (from the survey) */}
        <Route path="/group/shopping" element={<DollyShopping />} />
        <Route path="/profile" element={<Profile />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

export default App
