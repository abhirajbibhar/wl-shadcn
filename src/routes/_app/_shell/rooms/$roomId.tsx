import { createFileRoute } from '@tanstack/react-router';
import RoomPage from '~/pages/RoomPage';

export const Route = createFileRoute('/_app/_shell/rooms/$roomId')({
  component: RoomPage
});
