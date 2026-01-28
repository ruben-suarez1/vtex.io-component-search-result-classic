import { useState, useRef, useCallback, useEffect, useReducer } from 'react'
// eslint-disable-next-line no-restricted-imports
import { useRuntime } from 'vtex.render-runtime'
import {
  useSearchPageStateDispatch,
  useSearchPageState,
} from 'vtex.search-page-context/SearchPageContext'

import useSearchState from './useSearchState'

export const FETCH_TYPE = {
  NEXT: 'next',
  PREVIOUS: 'previous',
}

function reducer(state, action) {
  const { maxItemsPerPage, rollbackState } = action.args || {}

  switch (action.type) {
    case 'RESET':
      return {
        page: 1,
        nextPage: 2,
        previousPage: 0,
        from: 0,
        to: (maxItemsPerPage || 1) - 1,
      }

    case 'PERPAGE': {
      const { from, to, page, previousPage, nextPage } = action.args
      return {
        page,
        previousPage,
        nextPage,
        from,
        to,
      }
    }

    case 'ROLLBACK':
      return rollbackState

    default:
      return state
  }
}

const handleFetchMore = async (
  from,
  to,
  direction,
  fetchMoreLocked,
  setLoading,
  fetchMore,
  products,
  updateQueryError,
  fuzzy,
  operator,
  searchState
) => {
  if (fetchMoreLocked.current || products.length === 0) {
    return
  }
  fetchMoreLocked.current = true
  setLoading(true)

  return fetchMore({
    variables: {
      from,
      to,
      fuzzy,
      operator,
      searchState,
    },
    updateQuery: (prevResult, { fetchMoreResult }) => {
      setLoading(false)
      fetchMoreLocked.current = false

      if (!products || !fetchMoreResult) {
        updateQueryError.current = true
        return prevResult
      }

  /*     // Scroll inmediato al top (rápido), tu Paginator también hace smooth; puedes
      // dejar este como fallback o quitarlo si prefieres solo el smooth.
      try { window.scrollTo({ top: 0, behavior: 'auto' }) } catch (_) { } */

      // Estructuras posibles: search o productSearch (según la app)
      if (prevResult && prevResult.search && fetchMoreResult.search) {
        return {
          search: {
            ...fetchMoreResult.search,
            products: [...fetchMoreResult.search.products], // reemplaza
          },
        }
      }

      if (fetchMoreResult.productSearch) {
        return {
          ...fetchMoreResult,
          productSearch: {
            ...fetchMoreResult.productSearch,
            products: [...fetchMoreResult.productSearch.products], // reemplaza
          },
        }
      }

      // Si no match, marca error y regresa anterior
      updateQueryError.current = true
      return prevResult
    },
  }).catch(error => {
    setLoading(false)
    fetchMoreLocked.current = false
    updateQueryError.current = true
    return { error }
  })
}

const useFetchingMore = () => {
  const [loading, localSetMore] = useState(false)
  const { isFetchingMore } = useSearchPageState()
  const dispatch = useSearchPageStateDispatch()
  const setFetchMore = useCallback(
    value => {
      dispatch({ type: 'SET_FETCHING_MORE', args: { isFetchingMore: value } })
      localSetMore(value)
    },
    [dispatch]
  )

  const stateValue = isFetchingMore == null ? loading : isFetchingMore

  return [stateValue, setFetchMore]
}

export const useFetchMore = props => {
  const {
    page,
    maxItemsPerPage,
    fetchMore,
    products,
    queryData: { query, map, orderBy, priceRange },
  } = props

  const { setQuery, query: runtimeQuery } = useRuntime()
  const { fuzzy, operator, searchState } = useSearchState()
  const currentPage = (runtimeQuery.page && Number(runtimeQuery.page)) || page
  const initialState = {
    page: currentPage,
    nextPage: currentPage + 1,
    previousPage: currentPage - 1,
    from: (page - 1) * maxItemsPerPage,
    to: currentPage * maxItemsPerPage - 1,
  }

  const [pageState, pageDispatch] = useReducer(reducer, initialState)
  const [loading, setLoading] = useFetchingMore()
  const isFirstRender = useRef(true)
  const fetchMoreLocked = useRef(false) // prevents the user from sending two requests at once
  /* this is a temporary solution to deal with unexpected
  errors when the search result uses infinite scroll.
  This should be removed once infinite scrolling is removed */
  const [infiniteScrollError, setInfiniteScrollError] = useState(false)
  const updateQueryError = useRef(false) // TODO: refactor this ref
  useEffect(() => {
    if (!isFirstRender.current) {
      pageDispatch({ type: 'RESET', args: { maxItemsPerPage } })
    }

    isFirstRender.current = false
  }, [maxItemsPerPage, query, map, orderBy, priceRange])

  const handleFetchPerPage = async (currPage) => {
    const rollbackState = pageState
    const from = (currPage - 1) * maxItemsPerPage
    const to = currPage * maxItemsPerPage - 1
    const page = currPage
    const previousPage = currPage - 1
    const nextPage = currPage + 1

    const direction =
      currPage > pageState.page ? FETCH_TYPE.NEXT : FETCH_TYPE.PREVIOUS

    const promiseResult = await handleFetchMore(
      from,
      to,
      direction,
      fetchMoreLocked,
      setLoading,
      fetchMore,
      products,
      updateQueryError,
      fuzzy,
      operator,
      sessionStorage.getItem('searchState') ?? searchState
    )

    // Si hubo error en updateQuery => rollback
    if (!promiseResult || updateQueryError.current) {
      pageDispatch({ type: 'ROLLBACK', args: { rollbackState } })
      try {
        setQuery({ page: String(rollbackState.page) }, { replace: true, merge: true })
      } catch (_) { }
      return
    }

    // Éxito => confirmar nueva página y persistir en la URL
    pageDispatch({
      type: 'PERPAGE',
      args: { from, to, previousPage, page, nextPage },
    })

    try {
      setQuery({ page: String(page) }, { replace: true, merge: true })
    } catch (_) { }
  }

  return {
    handleFetchPerPage,
    loading,
    from: pageState.from,
    to: pageState.to,
    nextPage: pageState.nextPage,
    previousPage: pageState.previousPage,
    infiniteScrollError,
    page: pageState.page
  }
}
