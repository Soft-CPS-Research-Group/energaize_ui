import { expect, it } from 'vitest';
import { reviewedCollectorImage, type RuntimeHost } from './runtimeApi';

const host: RuntimeHost = {
  id: 'target', name: 'Cloud', mode: 'docker',
  percepta_collection_image: 'collector:stable',
  allowed_images: ['collector:stable', 'collector:candidate'],
};

it('uses the host default for a fresh deployment and preserves an approved installed release', () => {
  expect(reviewedCollectorImage(host)).toBe('collector:stable');
  expect(reviewedCollectorImage(host, 'collector:candidate')).toBe('collector:candidate');
});

it('requires approval for an alternate release and rejects an unlisted default', () => {
  expect(reviewedCollectorImage(host, 'collector:retired')).toBeUndefined();
  expect(reviewedCollectorImage({ ...host, allowed_images: [] })).toBeUndefined();
  const legacy = { ...host, allowed_images: undefined };
  expect(reviewedCollectorImage(legacy, 'collector:candidate')).toBeUndefined();
  expect(reviewedCollectorImage(legacy)).toBe('collector:stable');
});
