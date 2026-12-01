import { useState, type ImgHTMLAttributes } from 'react'

/** An <img> that fades in once loaded and lazy-loads by default. */
export default function FadeImage({ className = '', onLoad, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const [loaded, setLoaded] = useState(false)
  return (
    <img
      loading="lazy"
      decoding="async"
      {...props}
      className={`fade-img ${loaded ? 'is-loaded' : ''} ${className}`}
      onLoad={(e) => {
        setLoaded(true)
        onLoad?.(e)
      }}
      onError={(e) => {
        setLoaded(true)
        props.onError?.(e)
      }}
    />
  )
}
