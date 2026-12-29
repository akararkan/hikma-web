import React from 'react'

/** An object URL for a File/Blob, revoked when the file changes or the component unmounts. */
export function useObjectUrl(file) {
  const [url, setUrl] = React.useState(null)
  React.useEffect(() => {
    if (!file || !(file instanceof Blob)) { setUrl(null); return undefined }
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return url
}

/** Object URLs for a list of items' files (same order), all revoked when the list changes or the component unmounts. */
export function useObjectUrls(files) {
  const [urls, setUrls] = React.useState([])
  React.useEffect(() => {
    const made = (files || []).map(f => (f instanceof Blob ? URL.createObjectURL(f) : ''))
    setUrls(made)
    return () => made.forEach(u => u && URL.revokeObjectURL(u))
  }, [files])
  return urls
}
