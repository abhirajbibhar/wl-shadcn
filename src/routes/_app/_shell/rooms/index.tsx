import { createFileRoute } from '@tanstack/react-router';
import RoomsPage from '~/pages/RoomsPage';

export const Route = createFileRoute('/_app/_shell/rooms/')({
  component: RoomsPage
});
