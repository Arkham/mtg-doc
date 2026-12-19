module Ui.Bracket exposing (badge, bracketHelp, names, panel)

import Dict
import Html exposing (Html, a, article, button, details, div, h2, h3, header, li, node, p, span, strong, summary, text, ul)
import Html.Attributes exposing (attribute, style)
import Html.Events exposing (onClick, preventDefaultOn)
import Json.Decode as D
import Types exposing (Bracket(..), BracketAssessment, BracketAssessmentPosition(..), BracketReport, BracketReportExcluded, Tone(..), bracketToInt)
import Ui.Attr exposing (class, href, id, rel, target, title)
import Ui.Card as Card


names : Bracket -> String
names bracket =
    case bracket of
        Bracket1 ->
            "Exhibition"

        Bracket2 ->
            "Battlecruiser"

        Bracket3 ->
            "Clash"

        Bracket4 ->
            "High-Power"

        Bracket5 ->
            "Unlimited"


toneLabel : Tone -> String
toneLabel tone =
    case tone of
        ToneMax ->
            "Max power"

        ToneBalanced ->
            "Balanced"

        ToneCasual ->
            "Casual"


positionLabel : BracketAssessmentPosition -> String
positionLabel position =
    case position of
        BracketAssessmentPositionLow ->
            "Low"

        BracketAssessmentPositionMid ->
            "Mid"

        BracketAssessmentPositionHigh ->
            "High"


spellbookTag : String -> String
spellbookTag tag =
    Dict.fromList
        [ ( "E", "Exhibition" )
        , ( "C", "Core" )
        , ( "O", "Oddball" )
        , ( "P", "Powerful" )
        , ( "S", "Spicy" )
        , ( "R", "Ruthless" )
        , ( "B", "Banned" )
        ]
        |> Dict.get tag
        |> Maybe.withDefault tag


badge : Bracket -> String -> Html msg
badge bracket size =
    let
        num =
            bracketToInt bracket
    in
    span
        [ class ("bracket-badge b" ++ String.fromInt num ++ " " ++ size)
        , title ("Bracket " ++ String.fromInt num ++ ": " ++ names bracket)
        ]
        [ text (String.fromInt num) ]


powerMeter : Float -> String -> Html msg
powerMeter power position =
    div [ class "power-meter", attribute "aria-label" ("Power " ++ String.fromFloat power ++ " of 100") ]
        [ div [ class "power-track" ]
            (div [ class "power-fill", style "width" (String.fromFloat power ++ "%") ] []
                :: List.map (\x -> span [ class "power-tick", style "left" (String.fromInt x ++ "%") ] []) [ 25, 40, 65, 90 ]
            )
        , div [ class "power-labels small muted" ]
            [ span [] [ text "casual" ]
            , span [] [ text ("power " ++ String.fromFloat power ++ " · " ++ position) ]
            , span [] [ text "Unlimited" ]
            ]
        ]


type alias BracketGuide =
    { bracket : Bracket
    , tagline : String
    , facts : List ( String, String )
    }


bracketGuides : List BracketGuide
bracketGuides =
    [ { bracket = Bracket1
      , tagline = "Theme, flavor and the rule of cool come first."
      , facts =
            [ ( "Game length", "9+ turns" )
            , ( "Game Changers", "None" )
            , ( "Fast-mana GCs", "None" )
            , ( "2-card combos", "No" )
            , ( "Extra turns", "1 card max" )
            , ( "Land denial", "No" )
            ]
      }
    , { bracket = Bracket2
      , tagline = "Traditional, incremental Commander with a focused plan."
      , facts =
            [ ( "Game length", "8+ turns" )
            , ( "Game Changers", "None" )
            , ( "Fast-mana GCs", "None" )
            , ( "2-card combos", "No" )
            , ( "Extra turns", "1 card max" )
            , ( "Land denial", "No" )
            ]
      }
    , { bracket = Bracket3
      , tagline = "More disruption and consistency. No fast mana or two-card combos."
      , facts =
            [ ( "Game length", "7+ turns" )
            , ( "Game Changers", "Up to 3" )
            , ( "Fast-mana GCs", "None" )
            , ( "2-card combos", "No" )
            , ( "Extra turns", "1 card max" )
            , ( "Land denial", "No" )
            ]
      }
    , { bracket = Bracket4
      , tagline = "Well-tuned, explosive decks with most restrictions lifted."
      , facts =
            [ ( "Game length", "5+ turns" )
            , ( "Game Changers", "Up to 6" )
            , ( "Fast-mana GCs", "Up to 3" )
            , ( "2-card combos", "Yes" )
            , ( "Extra turns", "Yes" )
            , ( "Land denial", "No" )
            ]
      }
    , { bracket = Bracket5
      , tagline = "The strongest decks, prioritizing winning; includes cEDH."
      , facts =
            [ ( "Game length", "Very fast" )
            , ( "Game Changers", "Unlimited" )
            , ( "Fast-mana GCs", "Unlimited" )
            , ( "2-card combos", "Yes" )
            , ( "Extra turns", "Yes" )
            , ( "Land denial", "Yes" )
            ]
      }
    ]


guideCard : BracketGuide -> Html msg
guideCard g =
    article [ class ("bracket-guide-card b" ++ String.fromInt (bracketToInt g.bracket)) ]
        [ div [ class "bracket-guide-head" ]
            [ badge g.bracket "sm"
            , div [ class "bracket-guide-name" ]
                [ span [ class "bracket-guide-kicker" ]
                    [ text ("Bracket " ++ String.fromInt (bracketToInt g.bracket)) ]
                , strong [] [ text (names g.bracket) ]
                ]
            ]
        , p [ class "bracket-guide-tagline" ] [ text g.tagline ]
        , ul [ class "bracket-guide-facts" ]
            (List.map
                (\( label, value ) ->
                    li []
                        [ span [] [ text label ]
                        , strong [] [ text value ]
                        ]
                )
                g.facts
            )
        ]


{-| The dialog explaining how the five brackets differ.
-}
bracketHelp : { titleId : String, onClose : msg } -> Html msg
bracketHelp opts =
    div
        [ class "modal-backdrop"
        , Html.Events.on "click"
            (D.at [ "target", "className" ] D.string
                |> D.andThen
                    (\target ->
                        -- Only a click on the backdrop itself, not on the dialog.
                        if target == "modal-backdrop" then
                            D.succeed opts.onClose

                        else
                            D.fail "inside"
                    )
            )
        ]
        [ div [ class "modal bracket-guide-modal", attribute "role" "dialog", attribute "aria-modal" "true", attribute "aria-labelledby" opts.titleId ]
            [ header [ class "modal-head" ]
                [ div [ class "bracket-guide-title" ]
                    [ h2 [ id opts.titleId ] [ text "How the brackets compare" ]
                    , span [ class "bracket-guide-updated" ] [ text "December 2026 update" ]
                    ]
                , button [ class "modal-close", onClick opts.onClose ]
                    [ text "Close", node "mtg-focus" [ attribute "restore" "" ] [] ]
                ]
            , div [ class "modal-body bracket-guide" ]
                [ p [ class "bracket-guide-intro muted small" ]
                    [ text "Commander Brackets describe the kind of game you are looking for, not just which cards are legal. Each bracket allows more than the one below it." ]
                , div [ class "bracket-guide-grid" ] (List.map guideCard bracketGuides)
                , div [ class "bracket-guide-note small muted" ]
                    [ p []
                        [ strong [] [ text "Extra turns: " ]
                        , text "in brackets 1-3 the heuristic is no more than one extra-turn card, and you should not plan to take more than one additional turn."
                        ]
                    , p []
                        [ strong [] [ text "Fast mana: " ]
                        , text "bracket 4's up-to-three permanent fast mana Game Changers count toward its six Game Changers."
                        ]
                    , p []
                        [ strong [] [ text "Bracket 5: " ]
                        , text "no restrictions; it includes cEDH, though not every Bracket 5 deck is cEDH."
                        ]
                    ]
                ]
            ]
        , node "mtg-scroll-lock" [] []
        ]


{-| The bracket a deck fits, its checks, Game Changers and two-card combos: `assessment` is how the
deck shown measures up to `rules`, `before` how the deck as submitted did when there's a suggested
one, and `excluded` the cards the doc kept out for the bracket. `actions` go in the header, e.g.
changing the target bracket; `toCombos` jumps to the report's combos section, which lists them all
(none when the page has no such section).
-}
panel :
    Card.Ctx msg
    -> BracketReport
    ->
        { assessment : BracketAssessment
        , before : Maybe BracketAssessment
        , excluded : List BracketReportExcluded
        , actions : Maybe (Html msg)
        , toCombos : Maybe msg
        , onHelp : msg
        }
    -> Html msg
panel ctx b { assessment, before, excluded, actions, toCombos, onHelp } =
    let
        a_ =
            assessment

        was =
            before
                |> Maybe.map .bracket
                |> Maybe.andThen
                    (\w ->
                        if w /= a_.bracket then
                            Just w

                        else
                            Nothing
                    )

        limit =
            b.gameChangerLimit

        gameChangers =
            List.length a_.gameChangers

        slots =
            Maybe.withDefault (max gameChangers 0) limit

        twoCard =
            List.filter .twoCard a_.combos

        targetBracket =
            b.target

        bracket =
            a_.bracket

        options =
            List.filter (not << .inDeck) b.gameChangerOptions
    in
    div [ class "bracket-panel" ]
        [ div [ class "bracket-head" ]
            ([ badge a_.bracket "lg"
             , div [ class "bracket-title" ]
                [ div [ class "bracket-heading" ]
                    [ h2 [] [ text ("Bracket " ++ String.fromInt (bracketToInt bracket) ++ ": " ++ names bracket) ]
                    , button
                        [ class "bracket-help"
                        , onClick onHelp
                        , attribute "aria-label" "Compare the brackets"
                        , title "Compare the brackets"
                        ]
                        [ text "?" ]
                    ]
                , div [ class "muted small" ]
                    [ text
                        ("Target "
                            ++ String.fromInt (bracketToInt targetBracket)
                            ++ " · "
                            ++ toneLabel b.tone
                            ++ " · "
                            ++ positionLabel a_.position
                            ++ " "
                            ++ names targetBracket
                            ++ (case was of
                                    Just w ->
                                        " · was bracket " ++ String.fromInt (bracketToInt w)

                                    Nothing ->
                                        ""
                               )
                            ++ (case a_.spellbookTag of
                                    Just tag ->
                                        if tag == "" then
                                            ""

                                        else
                                            " · Commander Spellbook: " ++ spellbookTag tag

                                    Nothing ->
                                        ""
                               )
                        )
                    ]
                ]
             ]
                ++ (case actions of
                        Just act ->
                            [ div [ class "bracket-actions" ] [ act ] ]

                        Nothing ->
                            []
                   )
            )
        , powerMeter a_.power (String.toLower (positionLabel a_.position))
        , ul [ class "checks" ]
            (List.map
                (\c ->
                    li
                        [ class
                            (if c.ok then
                                "ok"

                             else
                                "bad"
                            )
                        ]
                        [ span [ class "check-icon", attribute "aria-hidden" "true" ]
                            [ text
                                (if c.ok then
                                    "✓"

                                 else
                                    "✕"
                                )
                            ]
                        , strong [] [ text c.label ]
                        , span [ class "muted" ] [ text c.detail ]
                        ]
                )
                a_.checks
                ++ [ li [ class "ok" ]
                        [ span [ class "check-icon", attribute "aria-hidden" "true" ] [ text "⏱" ]
                        , strong [] [ text "Game length" ]
                        , span [ class "muted" ] [ text ("expect at least " ++ String.fromInt b.minTurns ++ " turns before anyone wins") ]
                        ]
                   ]
            )
        , div [ class "grid2 bracket-grid" ]
            [ div []
                ([ h3 []
                    [ text "Game Changers "
                    , span [ class "muted" ]
                        [ text
                            (String.fromInt gameChangers
                                ++ (case limit of
                                        Just l ->
                                            " / " ++ String.fromInt l

                                        Nothing ->
                                            ""
                                   )
                            )
                        ]
                    ]
                 , if slots == 0 && gameChangers == 0 then
                    p [ class "muted small" ] [ text "None allowed in this bracket." ]

                   else
                    div [ class "gc-slots" ]
                        (List.map (\g -> div [ class "gc-slot filled" ] [ Card.name ctx g ]) a_.gameChangers
                            ++ (case limit of
                                    Just l ->
                                        List.repeat (max 0 (l - gameChangers))
                                            (div [ class "gc-slot empty" ] [ text "open slot" ])

                                    Nothing ->
                                        []
                               )
                        )
                 ]
                    ++ (if not (List.isEmpty options) && limit /= Just 0 then
                            [ p [ class "small muted gc-options" ]
                                (text "Best others for this deck: "
                                    :: (options
                                            |> List.take 4
                                            |> List.indexedMap
                                                (\i g ->
                                                    span []
                                                        ((if i > 0 then
                                                            [ text " · " ]

                                                          else
                                                            []
                                                         )
                                                            ++ [ Card.name ctx g.name ]
                                                        )
                                                )
                                       )
                                )
                            ]

                        else
                            []
                       )
                )
            , if List.isEmpty twoCard then
                text ""

              else
                let
                    -- The ones most often assembled early matter most to the bracket; the combos section has the rest.
                    shownTwoCard =
                        twoCard
                            |> List.sortBy (\c -> -(Maybe.withDefault -1 c.earlyPct))
                            |> List.take 3
                in
                div []
                    [ h3 [] [ text "Two-card combos" ]
                    , ul [ class "combo-speed" ]
                        (List.map
                            (\c ->
                                li []
                                    (span []
                                        (Card.list ctx " + " c.cards
                                            ++ [ text "\u{00A0}"
                                               , a
                                                    [ href c.url
                                                    , target "_blank"
                                                    , rel "noreferrer"
                                                    , class "small spellbook-link"
                                                    , attribute "aria-label" "View combo on Commander Spellbook"
                                                    ]
                                                    [ text "↗" ]
                                               ]
                                        )
                                        :: (case c.earlyPct of
                                                Just pct ->
                                                    [ span
                                                        [ class
                                                            ("small "
                                                                ++ (if pct > 15 then
                                                                        "warn"

                                                                    else
                                                                        "muted"
                                                                   )
                                                            )
                                                        ]
                                                        [ text (String.fromFloat pct ++ "% of games assembled before turn " ++ String.fromInt b.minTurns) ]
                                                    ]

                                                Nothing ->
                                                    []
                                           )
                                    )
                            )
                            shownTwoCard
                        )
                    , case toCombos of
                        Just jump ->
                            a [ class "small combo-speed-more", href "#combos", preventDefaultOn "click" (D.succeed ( jump, True )) ]
                                [ text
                                    (if List.length twoCard > List.length shownTwoCard then
                                        "See all " ++ String.fromInt (List.length twoCard) ++ " in Combos ↓"

                                     else
                                        "See them in Combos ↓"
                                    )
                                ]

                        Nothing ->
                            text ""
                    ]
            ]
        , if List.isEmpty excluded then
            text ""

          else
            details [ class "excluded" ]
                [ summary []
                    [ text
                        (String.fromInt (List.length excluded)
                            ++ " strong "
                            ++ (if List.length excluded == 1 then
                                    "card"

                                else
                                    "cards"
                               )
                            ++ " skipped to stay within your limits"
                        )
                    ]
                , ul []
                    (List.map
                        (\e -> li [] [ Card.name ctx e.name, text " ", span [ class "muted small" ] [ text ("· " ++ e.reason) ] ])
                        excluded
                    )
                ]
        ]
