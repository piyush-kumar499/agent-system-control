'use client';

import Shell from '@/components/Shell';
import PrivateLine from '@/components/PrivateLine';

export default function TalkSubmanagerPage() {
  return (
    <Shell pathname="/talk/submanager">
      <PrivateLine role="submanager" />
    </Shell>
  );
}
