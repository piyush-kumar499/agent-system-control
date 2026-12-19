'use client';

import Shell from '@/components/Shell';
import PrivateLine from '@/components/PrivateLine';

export default function TalkManagerPage() {
  return (
    <Shell pathname="/talk/manager">
      <PrivateLine role="manager" />
    </Shell>
  );
}
