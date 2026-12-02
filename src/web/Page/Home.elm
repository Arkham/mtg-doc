module Page.Home exposing (Mode, Model, Msg, Out(..), Photo, Reading, Showing, init, update, view)

import Api
import Dict
import Env exposing (Env)
import File exposing (File)
import File.Select
import Format
import Html exposing (Html, a, button, div, figure, h1, h2, img, input, li, node, p, section, span, strong, text, textarea, ul)
import Html.Attributes exposing (accept, attribute, disabled, height, hidden, multiple, style, value, width)
import Html.Events exposing (on, onClick, onInput, preventDefaultOn)
import Json.Decode as D
import Json.Encode
import Loadable exposing (Loadable(..))
import Process
import Route
import Site exposing (Site(..))
import Task
import Types exposing (..)
import Ui.Attr exposing (alt, class, href, placeholder, src, type_)
import Ui.Bracket as Bracket
import Ui.Card as Card
import Ui.Click as Click
import Ui.Icons as Icons
import Ui.Mana as Mana
import Ui.Style exposing (ariaSelected, aura)
import Wishlist exposing (Wish)


type Mode
    = Image
    | TextList


{-| What the decks section lists: the decks, or the cards their suggested swaps bring in.
-}
type Showing
    = Decks
    | Wishes


{-| Reading the deck: not asked to; sent (a list is read at once); photos being read, as far as
the job has got; or failed, and why.
-}
type Reading
    = Idle
    | Sending
    | Scanning RecognitionJob
    | Failed String


type alias Photo =
    { file : File, url : String }


type alias Model =
    { decks : Loadable (List DeckSummary)
    , photos : List Photo
    , text : String
    , preferredMode : Mode
    , reading : Reading
    , drag : Bool
    , filter : String
    , showing : Showing
    , copied : Bool

    -- Copies so far, so a notice only ends with the copy that started it.
    , copies : Int
    }


type Msg
    = GotDecks (Result String (List DeckSummary))
    | CardMsg Card.Msg
    | ChoseMode Mode
    | ClickedBrowse
    | ChoseFiles (List File)
    | Dropped (List File)
    | Pasted (List File)
    | GotPhotos (List Photo)
    | ClickedRemovePhoto Int
    | DraggedOver
    | DraggedAway
    | ChangedText String
    | ClickedAnalyze
    | GotStarted (Result String Api.Started)
    | PollDue String
    | GotJob String (Result String RecognitionJob)
    | ChangedFilter String
    | ChoseShowing Showing
    | CopiedWishlist
    | CopyNoticeEnded Int


{-| A deck read from photos or a list, ready for review.
-}
type Out
    = Recognized Recognition (List String)
    | Preview Card.Msg


{-| `decks` is the list as last loaded, drawn at once (coming back keeps the reader's place in it)
while it's fetched again.
-}
init : Env -> Maybe (List DeckSummary) -> ( Model, Cmd Msg )
init env decks =
    ( { decks = Maybe.map Loaded decks |> Maybe.withDefault Loading
      , photos = []
      , text = ""
      , preferredMode = Image
      , reading = Idle
      , drag = False
      , filter = ""
      , showing = Decks
      , copied = False
      , copies = 0
      }
    , Api.decksUnlessKnown env.site decks GotDecks
    )


{-| Photo recognition needs an LLM; fall back to text input when none is configured.
-}
mode : Loadable AppConfig -> Model -> Mode
mode config model =
    case config of
        Loaded c ->
            if c.llm then
                model.preferredMode

            else
                TextList

        _ ->
            model.preferredMode


{-| Whether the deck is being read, by any means.
-}
reading : Model -> Bool
reading model =
    case model.reading of
        Sending ->
            True

        Scanning _ ->
            True

        _ ->
            False


update : Loadable AppConfig -> Msg -> Model -> ( Model, Cmd Msg, Maybe Out )
update config msg model =
    case msg of
        CardMsg m ->
            ( model, Cmd.none, Just (Preview m) )

        GotDecks result ->
            ( { model
                | decks =
                    case ( result, model.decks ) of
                        ( Ok decks, _ ) ->
                            Loaded decks

                        -- A list already on the page stays: it's the decks as they last were.
                        ( Err _, Loaded decks ) ->
                            Loaded decks

                        ( Err e, _ ) ->
                            Unavailable e
              }
            , Cmd.none
            , Nothing
            )

        ChoseMode m ->
            ( { model | preferredMode = m }, Cmd.none, Nothing )

        ClickedBrowse ->
            ( model, File.Select.files [ "image/*" ] (\f fs -> ChoseFiles (f :: fs)), Nothing )

        ChoseFiles files ->
            let
                images =
                    List.filter (\f -> String.startsWith "image/" (File.mime f)) files
            in
            ( model
            , images
                |> List.map (\f -> File.toUrl f |> Task.map (Photo f))
                |> Task.sequence
                |> Task.perform GotPhotos
            , Nothing
            )

        Pasted files ->
            update config (ChoseFiles files) { model | preferredMode = Image }

        Dropped files ->
            update config (ChoseFiles files) { model | drag = False }

        GotPhotos photos ->
            ( { model | photos = model.photos ++ photos }, Cmd.none, Nothing )

        ClickedRemovePhoto i ->
            ( { model | photos = List.take i model.photos ++ List.drop (i + 1) model.photos }, Cmd.none, Nothing )

        DraggedOver ->
            ( { model | drag = True }, Cmd.none, Nothing )

        DraggedAway ->
            ( { model | drag = False }, Cmd.none, Nothing )

        ChangedText t ->
            ( { model | text = t }, Cmd.none, Nothing )

        ClickedAnalyze ->
            let
                m =
                    mode config model
            in
            ( { model | reading = Sending }
            , Api.recognize
                (if m == Image then
                    List.map .file model.photos

                 else
                    []
                )
                (if m == TextList then
                    model.text

                 else
                    ""
                )
                GotStarted
            , Nothing
            )

        GotStarted (Ok (Api.Recognized result)) ->
            done config result model

        GotStarted (Ok (Api.RecognitionStarted id)) ->
            ( model, Api.recognitionJob id (GotJob id), Nothing )

        GotStarted (Err e) ->
            failed e model

        PollDue id ->
            ( model, Api.recognitionJob id (GotJob id), Nothing )

        GotJob id (Ok job) ->
            case job.status of
                RecognitionJobStatusError { error } ->
                    failed error model

                RecognitionJobStatusDone { result } ->
                    done config result model

                RecognitionJobStatusRunning ->
                    ( { model | reading = Scanning job }, Process.sleep 600 |> Task.perform (\_ -> PollDue id), Nothing )

        GotJob _ (Err e) ->
            failed e model

        ChangedFilter f ->
            ( { model | filter = f }, Cmd.none, Nothing )

        ChoseShowing showing ->
            ( { model | showing = showing }, Cmd.none, Nothing )

        CopiedWishlist ->
            ( { model | copied = True, copies = model.copies + 1 }
            , Process.sleep 1500 |> Task.perform (\_ -> CopyNoticeEnded (model.copies + 1))
            , Nothing
            )

        CopyNoticeEnded count ->
            ( if count == model.copies then
                { model | copied = False }

              else
                model
            , Cmd.none
            , Nothing
            )


done : Loadable AppConfig -> Recognition -> Model -> ( Model, Cmd Msg, Maybe Out )
done config result model =
    ( { model | reading = Idle }
    , Cmd.none
    , Just
        (Recognized result
            (if mode config model == Image then
                List.map .url model.photos

             else
                []
            )
        )
    )


failed : String -> Model -> ( Model, Cmd Msg, Maybe Out )
failed e model =
    ( { model | reading = Failed e }, Cmd.none, Nothing )


welcome : Env -> Loadable (List DeckSummary) -> Html msg
welcome env decks =
    let
        examined =
            decks |> Loadable.toMaybe |> Maybe.map (List.filter .hasReport >> List.length) |> Maybe.withDefault 0
    in
    section [ class "home-hero" ]
        [ div [ class "home-hero-text" ]
            [ span [ class "hero-role" ]
                [ span [ attribute "aria-hidden" "true" ] [ text "♛" ], text " The mtg doc" ]
            , h1 [] [ text "The doc will see your deck now." ]
            , p []
                [ text
                    (if env.site == Published then
                        "Check-ups for Commander decks: what each one does today, its bracket and combos, and the swaps the doc prescribes."

                     else
                        "Snap a photo of your Commander deck. The doc reads every card, works out its bracket and prescribes swaps that fit your budget."
                    )
                ]
            , if examined > 0 then
                p [ class "home-hero-count" ]
                    [ text
                        (String.fromInt examined
                            ++ " "
                            ++ (if examined == 1 then
                                    "deck"

                                else
                                    "decks"
                               )
                            ++ " examined so far"
                        )
                    ]

              else
                text ""
            ]
        , div [ class "home-hero-doc", attribute "aria-hidden" "true" ]
            [ img [ src "./doc.webp", alt "", width 360, height 360 ] [] ]
        ]


deckGallery : Env -> Model -> List DeckSummary -> Html Msg
deckGallery env model decks =
    let
        matches haystack =
            String.contains (String.toLower model.filter) (String.toLower haystack)

        deckWords d =
            slugToString d.slug ++ " " ++ String.join " " d.commanders

        wishes =
            Wishlist.fromDecks decks

        showing =
            if List.isEmpty wishes then
                Decks

            else
                model.showing

        searchable =
            case showing of
                Decks ->
                    List.length decks

                Wishes ->
                    List.length wishes
    in
    section []
        [ div [ class "section-head" ]
            [ h2 [ class "home-section-title" ]
                [ text
                    (if env.site == Published then
                        "Decks"

                     else
                        "Your decks"
                    )
                ]
            , if List.isEmpty wishes then
                text ""

              else
                div [ class "segmented", attribute "role" "tablist", attribute "aria-label" "What to list" ]
                    [ button [ attribute "role" "tab", ariaSelected (showing == Decks), onClick (ChoseShowing Decks) ]
                        [ span [] [ text "Decks", span [ class "count" ] [ text (String.fromInt (List.length decks)) ] ] ]
                    , button [ attribute "role" "tab", ariaSelected (showing == Wishes), onClick (ChoseShowing Wishes) ]
                        [ span [] [ text "Wishlist", span [ class "count" ] [ text (String.fromInt (List.length wishes)) ] ] ]
                    ]
            , if searchable > 6 then
                input
                    [ type_ "search"
                    , class "deck-filter"
                    , placeholder
                        (case showing of
                            Decks ->
                                "Search commanders…"

                            Wishes ->
                                "Search cards or commanders…"
                        )
                    , value model.filter
                    , Ui.Attr.valueAttr model.filter
                    , onInput ChangedFilter
                    ]
                    []

              else
                text ""
            ]
        , if List.isEmpty decks then
            div [ class "empty" ]
                [ p [] [ text "No decks yet." ]
                , if env.site == Published then
                    p [ class "muted small" ] [ text "Run pnpm build:static after analyzing a deck." ]

                  else
                    text ""
                ]

          else
            text ""
        , case showing of
            Decks ->
                div [ class "deck-grid" ] (List.map (deckCard env) (List.filter (deckWords >> matches) decks))

            Wishes ->
                wishlist env
                    model
                    wishes
                    (List.filter (\w -> matches (w.name ++ " " ++ String.join " " (List.map deckWords w.decks))) wishes)
        ]


{-| The cards every deck's swaps bring in, each with how many decks want it (one copy each) and
which: the chips open those decks' suggestions.
-}
wishlist : Env -> Model -> List Wish -> List Wish -> Html Msg
wishlist env model wishes shown =
    let
        copies =
            List.sum (List.map (.decks >> List.length) wishes)

        priced =
            List.filterMap (\w -> Maybe.map (\price -> price * toFloat (List.length w.decks)) w.preview.priceUsd) wishes

        unpriced =
            List.length (List.filter (\w -> w.preview.priceUsd == Nothing) wishes)

        card w =
            Just { image = w.preview.image, scryfallUri = w.preview.scryfallUri }

        ctx =
            Card.withGallery (Card.galleryItems Dict.empty (List.map (\w -> ( w.name, card w )) shown))
                { index = Dict.empty, gallery = Nothing, canHover = env.canHover, lift = CardMsg }
    in
    div [ class "panel wishlist" ]
        [ div [ class "wishlist-head" ]
            [ p [ class "muted small" ]
                [ text
                    (plural (List.length wishes) "card" "cards"
                        ++ " the suggested swaps bring in, "
                        ++ plural copies "copy" "copies"
                        ++ " in all · "
                        ++ Format.money (Just (List.sum priced))
                        ++ (if unpriced > 0 then
                                " (" ++ String.fromInt unpriced ++ " without a price)"

                            else
                                ""
                           )
                    )
                ]
            , button [ class "small-btn", disabled (List.isEmpty shown) ]
                [ text
                    (if model.copied then
                        "✓ Copied"

                     else if List.length shown == List.length wishes then
                        "Copy as text"

                     else
                        "Copy these " ++ String.fromInt (List.length shown)
                    )
                , node "mtg-copy"
                    [ Html.Attributes.property "text" (Json.Encode.string (Wishlist.toText shown))
                    , on "copied" (D.succeed CopiedWishlist)
                    ]
                    []
                ]
            ]
        , ul [ class "card-hits wishlist-cards" ]
            (List.map
                (\w ->
                    li []
                        [ div [ class "card-hit-name" ]
                            [ span [ class "wish-count", attribute "title" (plural (List.length w.decks) "deck wants it" "decks want it") ]
                                [ text (String.fromInt (List.length w.decks) ++ "×") ]
                            , Card.nameWith ctx { name = w.name, card = card w, label = Nothing, class = Just "grow", key = Nothing }
                            , span [ class "wish-price" ] [ text (Format.money w.preview.priceUsd) ]
                            ]
                        , div [ class "card-hit-decks" ]
                            (List.map
                                (\d ->
                                    a [ class "deck-chip", href (Route.deckHref env.site d.slug Route.Optimized), aura d.colorIdentity ]
                                        [ Mana.colorIdentity env.base 14 d.colorIdentity
                                        , text
                                            (if List.isEmpty d.commanders then
                                                slugToString d.slug

                                             else
                                                String.join " + " d.commanders
                                            )
                                        ]
                                )
                                w.decks
                            )
                        ]
                )
                shown
            )
        , if List.isEmpty shown then
            p [ class "muted small" ] [ text "No card on the wishlist matches." ]

          else
            text ""
        ]


plural : Int -> String -> String -> String
plural n one many =
    String.fromInt n
        ++ " "
        ++ (if n == 1 then
                one

            else
                many
           )


{-| The whole card opens the deck, through a link stretched over it; the commanders' names over
the art preview their cards, so a reader can see what a deck does before opening it.
-}
deckCard : Env -> DeckSummary -> Html Msg
deckCard env d =
    let
        title =
            if List.isEmpty d.commanders then
                slugToString d.slug

            else
                String.join " + " d.commanders
    in
    div [ class "deck-card", aura d.colorIdentity ]
        [ a [ class "deck-card-link", href (Route.deckHref env.site d.slug Route.Current), attribute "aria-label" title ] []

        -- What the deck's page loads first: its report, the list it copies, the commanders' cards.
        , node "mtg-prefetch"
            [ attribute "urls" (Api.deckUrl env.site d.slug ++ " " ++ Api.fileUrl env.site d.slug "optimized.txt")
            , attribute "images"
                (d.commanderPreviews
                    |> Maybe.map (Dict.values >> List.filterMap .image >> String.join " ")
                    |> Maybe.withDefault ""
                )
            ]
            []
        , div [ class "deck-art" ]
            [ case d.image of
                Just image ->
                    img [ src image, alt "", attribute "loading" "lazy" ] []

                Nothing ->
                    span [] [ text "🃏" ]
            , div [ class "deck-art-top" ]
                [ Mana.colorIdentity env.base 20 d.colorIdentity
                , case d.bracket of
                    Just b ->
                        Bracket.badge b "sm"

                    Nothing ->
                        text ""
                ]
            , strong [ class "deck-art-name" ]
                (if List.isEmpty d.commanders then
                    [ text (slugToString d.slug) ]

                 else
                    let
                        ctx =
                            { index = Maybe.withDefault Dict.empty d.commanderPreviews
                            , gallery = Nothing
                            , canHover = env.canHover
                            , lift = CardMsg
                            }
                    in
                    Card.list ctx " + " d.commanders
                )
            ]
        , div [ class "deck-card-body" ]
            [ if d.hasReport then
                div [ class "deck-stats" ]
                    [ case d.bracket of
                        Just b ->
                            powerStat b d.power d.gameChangerCount

                        Nothing ->
                            text ""
                    , manaStat d
                    ]

              else
                span [ class "muted small" ] [ text "Not analyzed yet" ]
            , case d.swapCount of
                Just n ->
                    if n /= 0 then
                        span [ class "deck-suggest" ]
                            [ img [ src "./icon-64.png", alt "", width 18, height 18 ] []
                            , text
                                (String.fromInt n
                                    ++ " suggested "
                                    ++ (if n == 1 then
                                            "swap"

                                        else
                                            "swaps"
                                       )
                                    ++ (case d.targetBracket of
                                            Just t ->
                                                " for bracket " ++ String.fromInt (bracketToInt t)

                                            Nothing ->
                                                ""
                                       )
                                )
                            ]

                    else
                        text ""

                Nothing ->
                    text ""
            ]
        ]


powerStat : Bracket -> Maybe Float -> Maybe Int -> Html msg
powerStat bracket power gameChangers =
    div [ class "deck-stat" ]
        [ span [ class "deck-stat-label" ] [ text "Bracket" ]
        , div [ class "deck-stat-value" ]
            [ strong [] [ text (String.fromInt (bracketToInt bracket)) ]
            , span [] [ text (Bracket.names bracket) ]
            ]
        , case power of
            Just score ->
                div [ class ("deck-power b" ++ String.fromInt (bracketToInt bracket)), attribute "title" "Power score, out of 100" ]
                    [ div [ class "deck-power-track" ]
                        [ div [ style "width" (String.fromFloat (clamp 4 100 score) ++ "%") ] [] ]
                    , span [] [ text (String.fromInt (round score)) ]
                    ]

            Nothing ->
                text ""
        , case gameChangers of
            Just n ->
                span [ class "deck-stat-foot" ]
                    [ text
                        (case n of
                            0 ->
                                "No Game Changers"

                            1 ->
                                "1 Game Changer"

                            _ ->
                                String.fromInt n ++ " Game Changers"
                        )
                    ]

            Nothing ->
                text ""
        ]


manaStat : DeckSummary -> Html msg
manaStat d =
    let
        buckets =
            List.map String.fromInt (List.range 0 6) ++ [ "7+" ]

        counts =
            List.map (\k -> d.curve |> Maybe.andThen (Dict.get k) |> Maybe.withDefault 0) buckets

        peak =
            List.maximum counts |> Maybe.withDefault 0 |> max 1
    in
    div [ class "deck-stat" ]
        [ span [ class "deck-stat-label" ] [ text "Curve" ]
        , div [ class "deck-stat-value" ]
            [ strong [] [ text (d.avgManaValue |> Maybe.map String.fromFloat |> Maybe.withDefault "–") ]
            , span [] [ text "Average MV" ]
            ]
        , div [ class "mini-curve", attribute "aria-hidden" "true" ]
            (List.map
                (\n -> Html.i [ style "height" (String.fromFloat (max 6 (toFloat n / toFloat peak * 100)) ++ "%") ] [])
                counts
            )
        , span [ class "deck-stat-foot" ]
            [ text
                ([ Maybe.map (\n -> String.fromInt n ++ " lands") d.landCount
                 , Maybe.map (\n -> String.fromInt n ++ " ramp") d.rampCount
                 ]
                    |> List.filterMap identity
                    |> String.join " · "
                )
            ]
        ]


filesDecoder : D.Decoder (List File)
filesDecoder =
    D.list File.decoder


view : Env -> Loadable AppConfig -> Model -> Html Msg
view env config model =
    div [ class "stack" ]
        [ welcome env model.decks
        , if env.site == Published then
            text ""

          else
            let
                m =
                    mode config model

                canSubmit =
                    case m of
                        Image ->
                            not (List.isEmpty model.photos)

                        TextList ->
                            String.trim model.text /= ""
            in
            section [ class "panel analyze" ]
                [ div [ class "section-head" ]
                    [ h2 [ class "home-section-title" ] [ text "Analyze a deck" ]
                    , div [ class "segmented", attribute "role" "tablist" ]
                        [ button
                            [ attribute "role" "tab"
                            , ariaSelected (m == Image)
                            , onClick (ChoseMode Image)
                            , disabled (config |> Loadable.toMaybe |> Maybe.map (not << .llm) |> Maybe.withDefault False)
                            ]
                            [ text "Photo" ]
                        , button [ attribute "role" "tab", ariaSelected (m == TextList), onClick (ChoseMode TextList) ] [ text "Text list" ]
                        ]
                    ]
                , case m of
                    Image ->
                        dropzone env model

                    TextList ->
                        textarea
                            [ class "decklist"
                            , placeholder "Commander\n1 Atraxa, Praetors' Voice\n\nDeck\n1 Sol Ring\n1 Arcane Signet\n..."
                            , value model.text
                            , onInput ChangedText
                            ]
                            []
                , case model.reading of
                    Scanning progress ->
                        div [ class "scan-progress", attribute "role" "status" ]
                            [ div [ class "row between small" ]
                                [ span [] [ text progress.phase ]
                                , span [ class "muted" ]
                                    [ text
                                        (if progress.total > 1 then
                                            String.fromInt progress.done ++ " / " ++ String.fromInt progress.total

                                         else
                                            ""
                                        )
                                    ]
                                ]
                            , div [ class "progress" ]
                                [ div [ style "width" (String.fromFloat (max 4 (toFloat progress.done / toFloat (max 1 progress.total) * 100)) ++ "%") ] [] ]
                            , span [ class "muted small" ]
                                [ text "Reading the photo several times in overlapping crops, then double-checking anything only one pass saw." ]
                            ]

                    Failed e ->
                        p [ class "error" ] [ text e ]

                    _ ->
                        text ""
                , div [ class "row end" ]
                    [ button [ class "primary big", disabled (not canSubmit || reading model), onClick ClickedAnalyze ]
                        (if reading model then
                            [ span [ class "spinner", attribute "aria-hidden" "true" ] []
                            , text
                                (if m == Image then
                                    "Reading cards…"

                                 else
                                    "Checking cards…"
                                )
                            ]

                         else
                            [ text "Analyze deck" ]
                        )
                    ]
                , node "mtg-paste" [ on "images" (D.map Pasted (D.at [ "detail" ] filesDecoder)) ] []
                ]
        , case model.decks of
            Loading ->
                div [ class "loading" ] [ span [ class "spinner", attribute "aria-hidden" "true" ] [], text " Loading decks…" ]

            Unavailable e ->
                p [ class "error" ] [ text ("Couldn't load the decks: " ++ e) ]

            Loaded decks ->
                if not (List.isEmpty decks) || env.site == Published then
                    deckGallery env model decks

                else
                    text ""
        ]


dropzone : Env -> Model -> Html Msg
dropzone env model =
    div
        [ class
            ("dropzone "
                ++ (if model.drag then
                        "drag"

                    else
                        ""
                   )
                ++ " "
                ++ (if List.isEmpty model.photos then
                        ""

                    else
                        "has-files"
                   )
            )
        , on "click" (Click.unlessWithin { root = "dropzone", inside = [ "figure" ] } ClickedBrowse)
        , preventDefaultOn "dragover" (D.succeed ( DraggedOver, True ))
        , on "dragleave" (D.succeed DraggedAway)
        , preventDefaultOn "drop" (D.map (\fs -> ( Dropped fs, True )) (D.at [ "dataTransfer", "files" ] filesDecoder))
        ]
        [ input
            [ type_ "file"
            , accept "image/*"
            , multiple True
            , hidden True
            , on "change" (D.map ChoseFiles (D.at [ "target", "files" ] filesDecoder))
            ]
            []
        , if List.isEmpty model.photos then
            div [ class "dropzone-empty" ]
                [ div [ class "dropzone-icon", attribute "aria-hidden" "true" ] [ text "📷" ]
                , strong []
                    [ text
                        (if env.isTouch then
                            "Take a photo or choose from your library"

                         else
                            "Drop deck photos here"
                        )
                    ]
                , span [ class "muted small" ]
                    [ text
                        ((if env.isTouch then
                            ""

                          else
                            "or click to browse · paste a screenshot with ⌘V · "
                         )
                            ++ "Lay cards out so the names are readable; several photos are fine."
                        )
                    ]
                ]

          else
            div [ class "thumbs" ]
                (List.indexedMap
                    (\i photo ->
                        figure []
                            [ img [ src photo.url, alt (File.name photo.file) ] []
                            , button [ class "icon remove", attribute "aria-label" "Remove photo", onClick (ClickedRemovePhoto i) ] [ Icons.close ]
                            ]
                    )
                    model.photos
                    ++ [ button [ class "add-more" ] [ text "+ Add photo" ] ]
                )
        ]
