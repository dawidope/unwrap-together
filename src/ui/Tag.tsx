import type { ComponentPropsWithoutRef, JSX, ReactNode } from 'react'

/**
 * The gift tag (spec §12): a manila card with its top corners cut and a brass eyelet. Everything the
 * interface says is printed on one. `small` is the size that sits under the gift and holds a link;
 * `dark` is the key tag the giver keeps; `slip` is a plain slip of the same card, no eyelet.
 */
export function Tag(p: {
  as?: 'div' | 'section' | 'aside'
  small?: boolean
  dark?: boolean
  slip?: boolean
  className?: string
  children: ReactNode
} & Omit<ComponentPropsWithoutRef<'div'>, 'className' | 'children'>): JSX.Element {
  const { as: El = 'div', small, dark, slip, className, children, ...rest } = p
  const cls = ['ut-tag', small && 'ut-tag-s', dark && 'ut-tag-dark', slip && 'ut-tag-slip', className].filter(Boolean).join(' ')
  return (
    <El className={cls} {...rest}>
      <span className="ut-eyelet" aria-hidden="true" />
      <div className="ut-tag-card">{children}</div>
    </El>
  )
}
