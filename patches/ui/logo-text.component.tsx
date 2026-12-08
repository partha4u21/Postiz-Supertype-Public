import React from 'react';
import SafeImage from '@gitroom/react/helpers/safe.image';

export const LogoTextComponent = () => {
  return (
    <div className="flex items-center gap-[10px] text-white">
      <SafeImage
        src="/logo.png"
        width={28}
        height={28}
        alt=""
        className="rounded-[6px]"
      />
      <span className="text-[22px] font-[700] tracking-[-0.03em] leading-none">
        supertype
      </span>
    </div>
  );
};
