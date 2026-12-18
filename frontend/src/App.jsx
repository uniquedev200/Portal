import React from 'react';
import { Route, Routes } from 'react-router-dom';
import ParticipantPortal from './pages/ParticipantPortal';
import ProjectorBoard from './pages/ProjectorBoard';
import AdminConsole from './pages/AdminConsole';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<ParticipantPortal />} />
      <Route path="/projector" element={<ProjectorBoard />} />
      <Route path="/fishnchips" element={<AdminConsole />} />
    </Routes>
  );
}
