import { redirect } from 'next/navigation';

// Scheduling-only fork: the hosted agent UI is not offered.
export default function Layout() {
  redirect('/launches');
}
