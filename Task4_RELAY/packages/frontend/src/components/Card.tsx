import React from 'react'

type CardProps = {
  title?: string
  children: React.ReactNode
  className?: string
}

const Card = ({ title, children, className = '' }: CardProps) => {
  const classes = 'rounded-lg bg-gray-800/50 p-6 border border-gray-700'

  return (
    <div className={`${classes} ${className}`.trim()}>
      {title && <h3 className="text-lg font-medium text-lime-400 mb-4">{title}</h3>}
      {children}
    </div>
  )
}

export default Card
export { Card }
