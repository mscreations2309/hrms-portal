import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { EmptyState, Button } from '../components/ui.jsx';

export default function NotFound() {
  return (
    <EmptyState icon={Compass} title="Page not found" description="The page you are looking for does not exist or has moved."
      action={<Link to="/"><Button>Go to dashboard</Button></Link>} />
  );
}
