import { Link } from 'react-router-dom'
import { Icon } from './Icons.jsx'

// For someone who isn't in a group: starting one (on the Group page).
function StartGroupCard() {
  return (
    <section className="card">
      <h2>Start a new group.</h2>
      <p>Set up your move in a few quick steps, then share the invite code with your roommates.</p>
      <Link to="/group/new" className="btn btn-primary">
        <Icon name="plus" size={18} />
        Create group
      </Link>
    </section>
  )
}

export default StartGroupCard
