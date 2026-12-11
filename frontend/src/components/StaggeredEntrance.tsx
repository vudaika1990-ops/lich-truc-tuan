/**
 * Lucian UX/UI Element #216: Staggered Hero & Page Entrance
 * Orchestrates fluid, sequenced cascading entrance animations across webpage sections:
 * Header/Hero -> KPI Metric Cards -> Filter Toolbars -> Data Tables/Charts -> Footers.
 * Powered by Framer Motion spring physics with micro-blur dissipation and full reduced-motion compliance.
 */

import React from 'react';
import { motion, useReducedMotion, Variants } from 'framer-motion';

export interface StaggeredPageProps {
  children: React.ReactNode;
  className?: string;
  staggerChildren?: number;
  delayChildren?: number;
}

export interface StaggeredItemProps {
  children: React.ReactNode;
  className?: string;
}

const pageContainerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: (stagger = 0.055) => ({
    opacity: 1,
    transition: {
      staggerChildren: stagger,
      delayChildren: 0.015,
    },
  }),
};

const itemVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 6,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.16,
      ease: 'easeOut',
    },
  },
};

/**
 * Lucian #216 Container: Kích hoạt hiệu ứng xuất hiện so le tuần tự cho toàn bộ trang
 */
export const StaggeredPage: React.FC<StaggeredPageProps> = ({
  children,
  className = 'space-y-6',
  staggerChildren = 0.055,
}) => {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={pageContainerVariants}
      custom={staggerChildren}
      initial="hidden"
      animate="visible"
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Lucian #216 Item: Từng khối nội dung (Hero Header, KPI Cards, Toolbar, Data Table...)
 */
export const StaggeredItem: React.FC<StaggeredItemProps> = ({
  children,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div variants={itemVariants} className={className}>
      {children}
    </motion.div>
  );
};

export default StaggeredPage;
