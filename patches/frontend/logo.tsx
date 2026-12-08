'use client';

import SafeImage from '@gitroom/react/helpers/safe.image';

export const Logo = () => {
  return (
    <SafeImage
      src="/logo.png"
      width={48}
      height={48}
      alt="Supertype"
      className="mt-[8px] min-w-[48px] min-h-[48px] rounded-[10px]"
    />
  );
};
