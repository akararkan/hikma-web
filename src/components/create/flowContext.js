import React from 'react'

export const FlowCtx = React.createContext(null)
/** The state and actions of the create flow in progress (see FlowContext.jsx). */
export const useFlow = () => React.useContext(FlowCtx)
