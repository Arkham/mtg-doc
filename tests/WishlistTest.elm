module WishlistTest exposing (suite)

import Dict
import Expect
import Json.Decode as D
import Json.Encode as E
import Test exposing (Test, describe, test)
import Types exposing (DeckFormat(..), DeckSummary, Slug)
import Wishlist


deck : String -> List ( String, Maybe Float ) -> DeckSummary
deck slug wishes =
    { slug = toSlug slug
    , commanders = [ slug ]
    , format = DeckFormatCommander
    , createdAt = ""
    , hasReport = True
    , image = Nothing
    , colorIdentity = Nothing
    , bracket = Nothing
    , power = Nothing
    , gameChangerCount = Nothing
    , landCount = Nothing
    , rampCount = Nothing
    , avgManaValue = Nothing
    , curve = Nothing
    , swapCount = Nothing
    , targetBracket = Nothing
    , cards = []
    , commanderPreviews = Nothing
    , wishlist =
        if List.isEmpty wishes then
            Nothing

        else
            Just (Dict.fromList (List.map (\( n, p ) -> ( n, { image = Nothing, scryfallUri = "", priceUsd = p } )) wishes))
    }


{-| Slugs only come from JSON.
-}
toSlug : String -> Slug
toSlug s =
    case D.decodeValue Types.slugDecoder (E.string s) of
        Ok slug ->
            slug

        Err _ ->
            toSlug s


suite : Test
suite =
    describe "Wishlist"
        [ test "counts each card once per deck that wants it, most wanted first, then by name" <|
            \_ ->
                [ deck "a" [ ( "Sol Ring", Nothing ), ( "Birds of Paradise", Just 9 ) ]
                , deck "b" [ ( "Sol Ring", Just 2 ), ( "Arcane Signet", Just 1 ) ]
                , deck "c" []
                , deck "d" [ ( "Sol Ring", Just 3 ), ( "Birds of Paradise", Just 8 ) ]
                ]
                    |> Wishlist.fromDecks
                    |> List.map (\w -> ( w.name, w.preview.priceUsd, List.map (.slug >> Types.slugToString) w.decks ))
                    |> Expect.equal
                        [ ( "Sol Ring", Just 2, [ "a", "b", "d" ] )
                        , ( "Birds of Paradise", Just 9, [ "a", "d" ] )
                        , ( "Arcane Signet", Just 1, [ "b" ] )
                        ]
        , test "copies as text, one line a card with the copies it takes" <|
            \_ ->
                [ deck "a" [ ( "Sol Ring", Nothing ), ( "Birds of Paradise", Just 9 ) ]
                , deck "b" [ ( "Sol Ring", Just 2 ) ]
                ]
                    |> Wishlist.fromDecks
                    |> Wishlist.toText
                    |> Expect.equal "2 Sol Ring\n1 Birds of Paradise\n"
        ]
