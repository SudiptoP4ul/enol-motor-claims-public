import pytest

from app.models import UserRole
from app.services.roles import RoleNotAllowed, can_register_as_handler, decide_role

CUSTOMER, HANDLER = UserRole.CUSTOMER, UserRole.HANDLER


# first sign-in
def test_new_user_can_become_customer():
    assert decide_role(CUSTOMER, None, handler_allowed=False) == CUSTOMER


def test_new_user_can_become_handler_when_allowed():
    assert decide_role(HANDLER, None, handler_allowed=True) == HANDLER


def test_new_user_cannot_become_handler_when_not_allowed():
    with pytest.raises(RoleNotAllowed):
        decide_role(HANDLER, None, handler_allowed=False)


# returning users: the first role is permanent
def test_returning_user_keeps_their_role():
    assert decide_role(HANDLER, HANDLER, handler_allowed=True) == HANDLER


@pytest.mark.parametrize("current, requested", [(CUSTOMER, HANDLER), (HANDLER, CUSTOMER)])
def test_returning_user_cannot_switch_role(current, requested):
    with pytest.raises(RoleNotAllowed):
        decide_role(requested, current, handler_allowed=True)


# handler eligibility
def test_work_domain_is_allowed():
    assert can_register_as_handler("jane@aviva.com", {"aviva.com"}, signup_open=False)


def test_domain_check_ignores_case():
    assert can_register_as_handler("Jane@AVIVA.com", {"aviva.com"}, signup_open=False)


def test_other_domain_is_refused():
    assert not can_register_as_handler("jane@gmail.com", {"aviva.com"}, signup_open=False)


def test_lookalike_domain_is_refused():
    assert not can_register_as_handler("jane@notaviva.com", {"aviva.com"}, signup_open=False)


def test_testing_mode_allows_any_google_account():
    assert can_register_as_handler("jane@gmail.com", {"aviva.com"}, signup_open=True)
