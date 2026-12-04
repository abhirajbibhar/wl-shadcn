import { createFileRoute } from '@tanstack/react-router';
import JoinPage from '~/pages/JoinPage';

// Public on purpose (outside the signed-in area): invited people arrive here before they have a session.
export const Route = createFileRoute('/join/$token')({
  component: JoinPage
});
