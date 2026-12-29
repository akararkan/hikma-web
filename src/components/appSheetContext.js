import React from 'react'

export const SheetCtx = React.createContext(null)

/** { close(result), detent, setDetent(name), depth } — available to anything rendered inside an <AppSheet>. */
export const useAppSheet = () => React.useContext(SheetCtx) || { close() {}, detent: 'fit', setDetent() {}, depth: 0 }
