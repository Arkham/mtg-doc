module Wishlist exposing (Wish, fromDecks, toText)

{-| Every card the decks' suggested swaps bring in, across all decks: what their owners would have
to get. Ordered like `collectWishlist` in src/server/analysis/wishlist.ts.
-}

import Collate
import Dict exposing (Dict)
import Types exposing (CardPreview, DeckSummary)


{-| `decks` are those whose swaps bring the card in, one copy each.
-}
type alias Wish =
    { name : String
    , preview : CardPreview
    , decks : List DeckSummary
    }


{-| Wanted by the most decks first, then by name.
-}
fromDecks : List DeckSummary -> List Wish
fromDecks decks =
    List.foldr addDeck Dict.empty decks
        |> Dict.values
        |> List.sortBy (\w -> ( negate (List.length w.decks), Collate.key w.name ))


{-| One line a card, with the copies it takes: the format deck builders and stores import.
-}
toText : List Wish -> String
toText wishes =
    String.concat (List.map (\w -> String.fromInt (List.length w.decks) ++ " " ++ w.name ++ "\n") wishes)


addDeck : DeckSummary -> Dict String Wish -> Dict String Wish
addDeck deck wishes =
    Dict.foldl
        (\name preview ->
            Dict.update name
                (\wish ->
                    Just
                        (case wish of
                            Just w ->
                                { w
                                    | decks = deck :: w.decks
                                    , preview = { preview | priceUsd = orElse w.preview.priceUsd preview.priceUsd }
                                }

                            Nothing ->
                                { name = name, preview = preview, decks = [ deck ] }
                        )
                )
        )
        wishes
        (Maybe.withDefault Dict.empty deck.wishlist)


orElse : Maybe a -> Maybe a -> Maybe a
orElse later earlier =
    case earlier of
        Just _ ->
            earlier

        Nothing ->
            later
